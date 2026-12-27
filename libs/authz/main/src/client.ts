/**
 * @file Connect to OpenFGA, the service that answers who may do what.
 *
 * This is the only file that uses the OpenFGA client library. Other code reads and writes
 * relationships through `TupleClient`.
 */
import { setTimeout as delay } from "node:timers/promises";
import { OpenFgaClient, ConsistencyPreference, type Store } from "@openfga/sdk";
import model from "../model/v1.json" with { type: "json" };

// Keep this key in step with every field used by members.ts.
/** Name the permission store and rules that belong to one silo. */
export interface Binding {
  /** Locate the OpenFGA service. */
  apiUrl: string;
  /** Identify the store that holds this silo's relationships. */
  storeId: string;
  /** Fix the version of the permission rules used for every check. */
  authorizationModelId: string;
  /** Identify the silo. Object names include it, so silos cannot share relationships. */
  silo: string;
}
/** State one relationship, such as a person being a member of a silo. */
export interface Tuple {
  /** Name who holds the relationship. This can also be a group, such as the members of a team. */
  user: string;
  /** Name the relationship defined by the permission rules. */
  relation: string;
  /** Name what the relationship applies to. */
  object: string;
}
const consistent = { consistency: ConsistencyPreference.HigherConsistency };
const lostCreateCleanupDelayMs = 250;

/**
 * Encode the ids as one OpenFGA name, so that a separator inside an id cannot name another object.
 */
export function objectId(type: string, ...ids: string[]): string {
  return `${type}:${Buffer.from(JSON.stringify(ids)).toString("base64url")}`;
}

/** Create a client that fails quickly and leaves retries to the caller. */
function sdk(apiUrl: string, binding?: Binding) {
  return new OpenFgaClient({
    apiUrl,
    ...(binding && {
      storeId: binding.storeId,
      authorizationModelId: binding.authorizationModelId,
    }),
    // Let pg-boss retry failures, and stop each HTTP call after one second.
    retryParams: { maxRetry: 0 },
    baseOptions: { timeout: 1000 },
  });
}

/** Create the model during setup; let the handler write relationships. */
export async function createStore(
  apiUrl: string,
  silo: string,
  storeName = `members-${silo}`,
): Promise<Binding> {
  const client = sdk(apiUrl);
  let storeId: string | undefined;
  try {
    const store = await client.createStore({ name: storeName });
    storeId = store.id;
    client.storeId = storeId;
    const written = await client.writeAuthorizationModel({
      ...model,
      type_definitions: model.type_definitions.map(({ metadata, ...type }) => ({
        ...type,
        ...(metadata && { metadata }),
      })),
    });
    return {
      apiUrl,
      silo,
      storeId,
      authorizationModelId: written.authorization_model_id,
    };
  } catch (error) {
    let deleted = false;
    try {
      if (storeId) {
        await client.deleteStore();
        deleted = true;
      } else if (storeName !== `members-${silo}`) {
        deleted = (await deleteStoresNamed(apiUrl, storeName)) > 0;
        if (!deleted) {
          await delay(lostCreateCleanupDelayMs);
          deleted = (await deleteStoresNamed(apiUrl, storeName)) > 0;
        }
      }
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        `OpenFGA model creation and store cleanup failed. ${manualCleanup(storeName, storeId)}`,
        { cause: cleanupError },
      );
    }
    if (!storeId && storeName !== `members-${silo}` && !deleted) {
      throw new Error(
        `OpenFGA store creation failed before returning an id. ${manualCleanup(storeName)}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/** Tell an operator how to remove a store that could not be deleted automatically. */
function manualCleanup(name: string, id = "<id>"): string {
  return `If rebuild store "${name}" appears later, delete it with: npm run replay -- openfga --delete-store ${id}`;
}

/** List every store, following each page of results. */
async function stores(apiUrl: string): Promise<Store[]> {
  const client = sdk(apiUrl);
  const listed: Store[] = [];
  let token = "";
  do {
    const response = await client.listStores({ pageSize: 100, continuationToken: token });
    listed.push(...response.stores);
    token = response.continuation_token;
  } while (token);
  return listed;
}

/** Delete the stores left by a create call whose reply was lost. Return how many were found. */
async function deleteStoresNamed(
  apiUrl: string,
  name: string,
): Promise<number> {
  const client = sdk(apiUrl);
  const matches = (await stores(apiUrl)).filter((candidate) => candidate.name === name).map(({ id }) => id);
  for (const storeId of matches) await client.deleteStore({ storeId });
  return matches.length;
}

/** Show operators the stores left by rebuilds, so that unused ones can be deleted. */
export async function listRebuildStores(
  apiUrl: string,
  prefix: string,
): Promise<Array<{ id: string; name: string; createdAt: string }>> {
  return (await stores(apiUrl))
    .filter(({ name }) => name.startsWith(prefix))
    .map(({ id, name, created_at: createdAt }) => ({ id, name, createdAt }));
}

/** Delete a store chosen by its id. The caller must check that no silo still uses it. */
export async function deleteStoreById(apiUrl: string, storeId: string): Promise<void> {
  await sdk(apiUrl).deleteStore({ storeId });
}

/** Delete the store in this binding, for example after a failed rebuild. */
export async function deleteStore(binding: Binding): Promise<void> {
  await sdk(binding.apiUrl, binding).deleteStore();
}

/** Report that OpenFGA could not answer. Never treat this as a refusal or as permission. */
export class AuthorisationUnavailable extends Error {}

/** Read, check and write relationships for one silo with fully up-to-date answers. */
export class TupleClient {
  private readonly client: OpenFgaClient;
  /** Bind every call to one store and one version of the permission rules. */
  constructor(binding: Binding) {
    this.client = sdk(binding.apiUrl, binding);
  }

  /**
   * List every saved relationship that matches the filter. Throw when OpenFGA cannot be reached.
   */
  async read(filter: Partial<Tuple>): Promise<Tuple[]> {
    const tuples: Tuple[] = [];
    let token = "";
    do {
      const response = await this.client.read(filter, {
        ...consistent,
        pageSize: 100,
        continuationToken: token,
      });
      tuples.push(...response.tuples.map(({ key }) => key));
      token = response.continuation_token;
    } while (token);
    return tuples;
  }

  /** Answer one permission question. Report an outage as `unavailable` instead of throwing. */
  async check(tuple: Tuple) {
    try {
      const response = await this.client.check(tuple, consistent);
      return { allowed: response.allowed === true, status: "ok" as const };
    } catch (cause) {
      return {
        allowed: false as const,
        status: "unavailable" as const,
        error: new AuthorisationUnavailable("Authorisation check unavailable", { cause }),
      };
    }
  }

  /** Require every requested tuple; refuse the batch if a check is missing or fails. */
  async checkAll(tuples: Tuple[]) {
    try {
      /** Number each question so that its answer can be matched. */
      function correlatedCheck(tuple: Tuple, index: number) {
        return { ...tuple, correlationId: String(index) };
      }
      const checks = tuples.map(correlatedCheck);
      const response = await this.client.batchCheck({ checks }, consistent);
      const answers = new Map<string, (typeof response.result)[number]>();
      for (const result of response.result) answers.set(result.correlationId, result);
      let allowed = true;
      let failedCheck: (typeof response.result)[number] | undefined;
      for (let index = 0; index < tuples.length; index++) {
        const answer = answers.get(String(index));
        if (answer?.error) {
          failedCheck = answer;
        } else if (!answer?.allowed) {
          allowed = false;
        }
      }
      // Do not grant access on failure, and keep any explicit denial in the result.
      if (allowed && failedCheck) {
        throw new Error('Authorisation batch item unavailable', { cause: failedCheck.error });
      }
      return { allowed, status: 'ok' as const };
    } catch (cause) {
      return { allowed: false as const, status: 'unavailable' as const, error: new AuthorisationUnavailable('Authorisation checks unavailable', { cause }) };
    }
  }

  /** Write changes and the event receipt together; reject a duplicate receipt. */
  async write(writes: Tuple[], deletes: Tuple[]): Promise<void> {
    await this.client.write({ writes, deletes });
  }
}
