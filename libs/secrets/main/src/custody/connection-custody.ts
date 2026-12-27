// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Jente Rosseel
// Adapt the OC1 Secret and HMAC checks. Keep their notice in connection-custody.NOTICE.
/** @file Save and recover a connection credential in its versioned Kubernetes Secret. */

import { z } from 'zod';

import { personalKeyCommandSchema } from '@opencrane/protocol/personal-connections';
import { messageJsonSchema } from '@opencrane/protocol-json';

import { digest, equalDigest } from '@opencrane/secrets-stages/digest';
import { metadataFor, nameFor, prefix, recordFor } from '@opencrane/secrets-stages/identity';
import { custodyStageSchema, connectionIdentifierSchema as identifier }
  from '@opencrane/secrets-stages/stage';
import type { ConnectionStage, CompanyConnectionStage, CustodyStage }
  from '@opencrane/secrets-stages/types';
import {
  companyStage, CredentialFormat, CustodyStatus, listedCandidates, OAuthField,
  personalStage, preparedAttempt, ReadPurpose, validationStage,
} from '@opencrane/secrets-stages/values';

import type { ConnectionIdentity, Keyring, Result } from './connection-custody.types.ts';
import { readResponse, decodeToken, matchesMetadata } from './connection-custody-response.ts';
import { connectionStageJournal } from './connection-stage-journal.ts';

type MaterialPurpose = typeof ReadPurpose[keyof typeof ReadPurpose];
type AccessFormat = typeof CredentialFormat[keyof typeof CredentialFormat];
type OAuthTokenField = typeof OAuthField[keyof typeof OAuthField];

const textSchema = z.string();
const requiredIdentifier = textSchema.min(1);
const maximumTokenCharacters = 11_000;
const maximumContinuationLength = 4_096;
const maximumPageEntries = 25;
const continuationSchema = textSchema.max(maximumContinuationLength);
const candidates = z.array(messageJsonSchema);
const storedToken = textSchema.max(maximumTokenCharacters);
/** Use the Kubernetes Opaque format for both writing and verifying the stored token. */
const opaqueSecret = 'Opaque';
const secretSchema = z.object({
  immutable: z.literal(true), type: z.literal(opaqueSecret),
  metadata: z.object({ name: z.string(), namespace: z.string(), uid: requiredIdentifier,
    resourceVersion: requiredIdentifier, labels: z.record(z.string(), z.string()),
    annotations: z.record(z.string(), z.string()) }),
  data: z.object({ token: storedToken }),
});
type Secret = z.infer<typeof secretSchema>;
const trySecret = secretSchema.safeParse.bind(secretSchema);
/** Bound the private Kubernetes list reply before checking each candidate. */
const maximumPageBytes = 1_048_576;
const pageSchema = z.object({
  metadata: z.object({ continue: continuationSchema.optional() }),
  items: candidates.max(maximumPageEntries),
});

/** Keep credentials in one namespace reached through the server's private kubectl proxy. */
export function connectionCustody(apiUrl: string, namespace: string, keyring: Keyring,
  journalDirectory: string)
{
  return new ConnectionCustody(apiUrl, namespace, keyring, journalDirectory);
}
class ConnectionCustody
{
  private readonly namespace: string;
  private readonly keys = new Map<string, Buffer>();
  private readonly currentKeyId: string;
  private readonly collection: string;
  private readonly journal: ReturnType<typeof connectionStageJournal>;
  /** Check the local proxy, namespace and keyring before sending any request. */
  constructor(apiUrl: string, namespace: string, keyring: Keyring,
    journalDirectory: string)
  {
    this.namespace = namespace;
    const api = URL.parse(apiUrl);
    if (!api || api.protocol !== 'http:' || api.hostname !== '127.0.0.1'
        || api.username || api.password || api.pathname !== '/' || api.search || api.hash
        || !/^[a-z0-9](?:[-a-z0-9]{0,61}[a-z0-9])?$/u.test(namespace)) {
      throw new Error('Connection custody configuration invalid');
    }
    for (const [keyId, key] of Object.entries(keyring.keys)) {
      if (!identifier.safeParse(keyId).success || key.length < 32 || key.length > 128) {
        throw new Error('Connection custody keyring invalid');
      }
      this.keys.set(keyId, Buffer.from(key));
    }
    this.currentKeyId = keyring.currentKeyId;
    if (!this.keys.has(this.currentKeyId)) {
      throw new Error('Connection custody keyring invalid');
    }
    this.collection = `${api.origin}/api/v1/namespaces/${namespace}/secrets`;
    this.journal = connectionStageJournal(journalDirectory);
  }

  /** Keep requests on the configured proxy and refuse redirects. */
  private async request(method: string, name?: string, body?: object, query?: URLSearchParams)
  {
    let url = this.collection;
    if (name) {
      url += `/${name}`;
    }
    if (query) {
      url += `?${query.toString()}`;
    }
    const options: RequestInit = { method, redirect: 'error', signal: AbortSignal.timeout(5000) };
    if (body) {
      options.headers = { 'content-type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    return fetch(url, options);
  }
  /** Check the stored credential against the operation and any known identity. */
  private verify(secret: Secret, input: CustodyStage, expected?: ConnectionIdentity,
    material?: string): ConnectionIdentity | undefined
  {
    const metadata = metadataFor(input);
    const name = nameFor(input);
    if (secret.metadata.name !== name || secret.metadata.namespace !== this.namespace
        || !matchesMetadata(secret.metadata.labels, metadata.labels)
        || !matchesMetadata(secret.metadata.annotations, metadata.annotations)) {
      return undefined;
    }
    const identity = { reference: name, uid: secret.metadata.uid,
      resourceVersion: secret.metadata.resourceVersion };
    if (expected && !sameIdentity(identity, expected)) {
      return undefined;
    }
    const key = this.keys.get(secret.metadata.annotations[`${prefix}keyId`] ?? '');
    const verifier = secret.metadata.annotations[`${prefix}verifier`] ?? '';
    const token = decodeToken(secret.data.token);
    if (!key || !token) {
      return undefined;
    }
    const actual = digest(key, input, token.toString('utf8'));
    if (!equalDigest(actual, verifier)) {
      return undefined;
    }
    if (material !== undefined && !equalDigest(digest(key, input, material), verifier)) {
      return undefined;
    }
    return identity;
  }
  /** Require independent evidence of the original object before accepting a retry. */
  async recover(input: CustodyStage, expected?: ConnectionIdentity,
    material?: string): Promise<Result>
  {
    try {
      const checked = checkedStage(input);
      const name = nameFor(checked);
      // Rebuild missing preparation only when the caller supplies independent identity evidence.
      if (!await this.journal.prepared(recordFor(checked), expected !== undefined)) {
        return { status: CustodyStatus.Conflict };
      }
      const recorded = await this.journal.identity(name);
      const response = await this.request('GET', name);
      if (response.status === 404) {
        return { status: CustodyStatus.NotFound };
      }
      if (!response.ok) {
        return { status: CustodyStatus.Uncertain };
      }
      const secret = await readResponse(response, trySecret);
      if (!secret.success) {
        return { status: CustodyStatus.Conflict };
      }
      // Require evidence from the create reply. Copied Secret fields cannot prove its UID.
      const original = recorded ?? expected;
      if (!original) {
        return { status: CustodyStatus.Conflict };
      }
      const identity = this.verify(secret.data, checked, original, material);
      if (identity && expected && !sameIdentity(identity, expected)) {
        return { status: CustodyStatus.Conflict };
      }
      if (!identity) {
        return { status: CustodyStatus.Conflict };
      }
      if (!await this.journal.pin(identity)) {
        return { status: CustodyStatus.Conflict };
      }
      return { status: CustodyStatus.Recovered, identity };
    } catch {
      // Keep transport errors private: they can contain request or response material.
      return { status: CustodyStatus.Uncertain };
    }
  }
  /** Create one private copy or recover the copy already prepared for this operation. */
  async stage(input: CustodyStage, material: string,
    expected?: ConnectionIdentity): Promise<Result>
  {
    const checked = checkedStage(input);
    if (Buffer.byteLength(material) === 0 || Buffer.byteLength(material) > 8192) {
      throw new Error('Connection material invalid');
    }
    // Read a recorded identity before trying another create. Never adopt its replacement.
    if (expected) {
      return this.recover(checked, expected, material);
    }
    const metadata = metadataFor(checked);
    metadata.annotations[`${prefix}stage`] = JSON.stringify(checked);
    metadata.annotations[`${prefix}keyId`] = this.currentKeyId;
    const key = this.keys.get(this.currentKeyId)!;
    metadata.annotations[`${prefix}verifier`] = digest(key, checked, material);
    const materialBytes = Buffer.from(material);
    const body = { apiVersion: 'v1', kind: 'Secret', immutable: true, type: opaqueSecret,
      metadata: { name: nameFor(checked), namespace: this.namespace, ...metadata },
      data: { token: materialBytes.toString('base64') } };
    try {
      if (!await this.journal.prepared(recordFor(checked), true)) {
        return { status: CustodyStatus.Conflict };
      }
      const recorded = await this.journal.identity(nameFor(checked));
      if (recorded) {
        return this.recover(checked, recorded, material);
      }
      if (!await this.journal.claimCreate(nameFor(checked))) {
        return this.recoverCreate(checked, material);
      }
      const response = await this.request('POST', undefined, body);
      if (response.ok) {
        const secret = await readResponse(response, trySecret);
        if (!secret.success) {
          return { status: CustodyStatus.Conflict };
        }
        const identity = this.verify(secret.data, checked, undefined, material);
        if (!identity) {
          return { status: CustodyStatus.Conflict };
        }
        if (!await this.journal.pin(identity)) {
          return { status: CustodyStatus.Conflict };
        }
        return { status: CustodyStatus.Staged, identity };
      }
    } catch {
      // Resolve a lost reply by reading this name, without creating a second generation.
      return this.recoverCreate(checked, material);
    }
    return this.recoverCreate(checked, material);
  }
  /** Call under the profile stage lock, after confirming the live callback worker. */
  async claimSend(input: CustodyStage)
  {
    const stage = checkedStage(input);
    if (!stage.attemptId || Date.now() >= stage.appendUntil) {
      return false;
    }
    return this.journal.claimSend(nameFor(stage));
  }
  /** Check under the profile lock whether a refresh could have reached the provider. */
  async hasSendClaim(input: CustodyStage)
  {
    const stage = checkedStage(input);
    return this.journal.hasSendClaim(nameFor(stage));
  }
  /** Call only under the profile lock, with authority from an exact saved revocation. */
  async revokeOnce(operationId: string, send: () => Promise<void>)
  {
    return this.journal.revokeOnce(operationId, send);
  }
  /** Prepare private consent material once. A saved create claim prevents another create. */
  async prepareAttempt(input: Omit<ConnectionStage, 'appendUntil'> |
    Omit<CompanyConnectionStage, 'appendUntil'>, material: () => string)
  {
    try {
      const record = await this.journal.preparation(input.operationId);
      const appendUntil = record?.appendUntil ?? Date.now() + 600_000;
      const stage = checkedStage({ ...input, appendUntil });
      if (stage.purpose === validationStage || !stage.attemptId || Date.now() >= appendUntil) {
        return { status: CustodyStatus.Uncertain } as const;
      }
      if (!record) {
        await this.stage(stage, material());
      }
      const recovered = await this.recover(stage);
      if (recovered.status !== CustodyStatus.Recovered || !recovered.identity) {
        return { status: CustodyStatus.Uncertain } as const;
      }
      const contents = await this.readAttempt(stage, recovered.identity);
      if (contents === undefined || Date.now() >= stage.appendUntil) {
        return { status: CustodyStatus.Uncertain } as const;
      }
      return { status: preparedAttempt, stage, identity: recovered.identity, contents } as const;
    } catch {
      return { status: CustodyStatus.Uncertain } as const;
    }
  }
  /** Read only an exact private attempt. Never expose this through a member or admin API. */
  async readAttempt(input: CustodyStage, expected: ConnectionIdentity)
  {
    return this.readMaterial(input, expected, ReadPurpose.Attempt);
  }
  /** Read access material only under the broker's profile lock. */
  async readAccessMaterial(input: ConnectionStage, expected: ConnectionIdentity,
    format: AccessFormat = CredentialFormat.OAuth)
  {
    if (input.purpose !== personalStage) {
      return undefined;
    }
    if (format === CredentialFormat.Bearer) {
      const material = await this.readMaterial(input, expected, ReadPurpose.Active);
      if (!personalKeyCommandSchema.shape.material.safeParse(material).success) {
        return undefined;
      }
      return material;
    }
    return this.readOAuthToken(input, expected, OAuthField.Access);
  }
  /** Check private refresh availability without returning any material to the command. */
  async hasRefreshMaterial(input: CustodyStage, expected: ConnectionIdentity)
  {
    return await this.readRefreshMaterial(input, expected) !== undefined;
  }
  /** Read an exact generation only for the private refresh worker. */
  async readRefreshMaterial(input: CustodyStage, expected: ConnectionIdentity)
  {
    return this.readOAuthToken(input, expected, OAuthField.Refresh);
  }
  /** Return only the requested field of a verified active credential. */
  private async readOAuthToken(input: CustodyStage, expected: ConnectionIdentity,
    field: OAuthTokenField)
  {
    try {
      if (input.attemptId) {
        return undefined;
      }
      const contents = await this.readMaterial(input, expected, ReadPurpose.Active);
      const schema = z.object({ [field]: textSchema.regex(/^[\x21-\x7e]{1,4096}$/u) });
      if (contents === undefined) {
        return undefined;
      }
      return schema.parse(JSON.parse(contents))[field];
    } catch {
      return undefined;
    }
  }
  /** Read an exact generation privately for its saved revocation. */
  async readRevocationMaterial(input: CustodyStage, expected: ConnectionIdentity)
  {
    if (input.attemptId) {
      return undefined;
    }
    // Allow cleanup to revoke tokens whose local deletion has started but not finished.
    // Keep ordinary attempt and refresh readers blocked by their deletion markers.
    return this.readMaterial(input, expected, ReadPurpose.Revocation);
  }
  /** Block ordinary reads once deletion starts or an attempt expires. */
  private async unreadable(stage: CustodyStage)
  {
    return await this.journal.deletion(nameFor(stage)) !== undefined ||
      (stage.attemptId !== undefined && Date.now() >= stage.appendUntil);
  }
  /** Verify the purpose and exact stored identity before returning private data. */
  private async readMaterial(input: CustodyStage, expected: ConnectionIdentity,
    purpose: MaterialPurpose)
  {
    try {
      const stage = checkedStage(input);
      if (!canReadMaterial(stage, purpose) || !expected ||
          (purpose !== ReadPurpose.Revocation && await this.unreadable(stage))) {
        return undefined;
      }
      const recovered = await this.recover(stage, expected);
      if (recovered.status !== CustodyStatus.Recovered) {
        return undefined;
      }
      const response = await this.request('GET', expected.reference);
      if (!response.ok) {
        await response.body?.cancel();
        return undefined;
      }
      const checkSecret = secretSchema.parse.bind(secretSchema);
      const secret = await readResponse(response, checkSecret);
      if (!this.verify(secret, stage, expected)) {
        return undefined;
      }
      // Refuse retirement or expiry that happened while the private read was waiting.
      if (purpose !== ReadPurpose.Revocation && await this.unreadable(stage)) {
        return undefined;
      }
      const bytes = decodeToken(secret.data.token);
      return bytes?.toString('utf8');
    } catch {
      return undefined;
    }
  }
  /** Read one private maintenance page. Never expose its contents through a user API. */
  async candidates(continuation?: string)
  {
    try {
      if (continuation !== undefined && continuation.length > maximumContinuationLength) {
        return { status: CustodyStatus.Uncertain } as const;
      }
      const parameters = { limit: String(maximumPageEntries),
        labelSelector: 'app.kubernetes.io/managed-by=opencrane-server' };
      const query = new URLSearchParams(parameters);
      if (continuation) {
        query.set('continue', continuation);
      }
      const response = await this.request('GET', undefined, undefined, query);
      if (!response.ok) {
        await response.body?.cancel();
        return { status: CustodyStatus.Uncertain } as const;
      }
      const checkPage = pageSchema.parse.bind(pageSchema);
      const page = await readResponse(response, checkPage, maximumPageBytes);
      const stages: CustodyStage[] = [];
      for (const item of page.items) {
        const stage = this.candidate(item);
        if (stage) {
          stages.push(stage);
        }
      }
      return { status: listedCandidates, stages, complete: stages.length === page.items.length,
        continuation: page.metadata.continue || undefined } as const;
    } catch {
      return { status: CustodyStatus.Uncertain } as const;
    }
  }
  /** Skip a malformed entry so the rest of a maintenance page can still be checked. */
  private candidate(item: z.core.util.JSONType): CustodyStage | undefined
  {
    try {
      const secret = secretSchema.parse(item);
      const record = secret.metadata.annotations[`${prefix}stage`];
      if (!record) {
        return undefined;
      }
      const raw = messageJsonSchema.parse(JSON.parse(record));
      const stage = checkedStage(raw);
      // Use the keyed check to find a profile, never to establish the original UID.
      if (this.verify(secret, stage)) {
        return stage;
      }
      return undefined;
    } catch {
      // Retain damaged objects without blocking healthy neighbours or later pages.
      return undefined;
    }
  }
  /** Require the pending deletion and saved identity to agree with the caller. */
  private async matchesDeletion(input: CustodyStage, expected: ConnectionIdentity,
    pending: ConnectionIdentity)
  {
    const recorded = await this.journal.identity(nameFor(input));
    const prepared = await this.journal.prepared(recordFor(input), false);
    return prepared && recorded !== undefined && sameIdentity(recorded, expected)
      && sameIdentity(pending, expected);
  }
  /** Require an exact identity and keep consent attempts out of ordinary removal. */
  async remove(input: CustodyStage, expected?: ConnectionIdentity): Promise<Result>
  {
    if (!expected || input.attemptId !== undefined) {
      return { status: CustodyStatus.Conflict };
    }
    return this.retire(input, expected);
  }
  /** Retire an exact superseded OAuth copy only after its replacement is saved. */
  async retire(input: CustodyStage, expected: ConnectionIdentity): Promise<Result>
  {
    try {
      const checked = checkedStage(input);
      const pending = await this.journal.deletion(nameFor(checked));
      if (pending) {
        if (!await this.matchesDeletion(checked, expected, pending)) {
          return { status: CustodyStatus.Conflict };
        }
        const result = await this.confirmRemoval(expected.reference);
        if (result.status === CustodyStatus.Deleted) {
          return result;
        }
        // Retry a failed send only while the original object is still unchanged.
        // Keep changed versions, including objects waiting for finalisers.
        const observed = await this.recover(checked, expected);
        if (observed.status !== CustodyStatus.Recovered) {
          return result;
        }
      }
      const observed = await this.recover(checked, expected);
      if (observed.status !== CustodyStatus.Recovered) {
        return observed;
      }
      if (!await this.journal.markDeletion(expected)) {
        return { status: CustodyStatus.Conflict };
      }
      const preconditions = { uid: expected.uid, resourceVersion: expected.resourceVersion };
      const response = await this.request('DELETE', expected.reference, { preconditions });
      if (response.ok) {
        return await this.confirmRemoval(expected.reference);
      }
      if (response.status === 404) {
        return { status: CustodyStatus.NotFound };
      }
      if (response.status === 409) {
        // Observe the conflict and stop. Never retry deletion with the new identity.
        await this.recover(checked, expected);
        return { status: CustodyStatus.Conflict };
      }
      return { status: CustodyStatus.Uncertain };
    } catch {
      return { status: CustodyStatus.Uncertain };
    }
  }
  /** Check that the object has disappeared before reporting deletion. */
  private async confirmRemoval(reference: string): Promise<Result>
  {
    const response = await this.request('GET', reference);
    // Confirm absence. A successful DELETE can leave the credential readable behind a finaliser.
    await response.body?.cancel();
    if (response.status === 404) {
      return { status: CustodyStatus.Deleted };
    }
    return { status: CustodyStatus.Uncertain };
  }
  /** Keep an uncertain create outcome unresolved if no object can be found. */
  private async recoverCreate(input: CustodyStage, material: string): Promise<Result>
  {
    const recovered = await this.recover(input, undefined, material);
    if (recovered.status === CustodyStatus.NotFound) {
      return { status: CustodyStatus.Uncertain };
    }
    return recovered;
  }
}

/** Restrict private reads to the purpose of this stage. */
function canReadMaterial(stage: CustodyStage, purpose: MaterialPurpose)
{
  if (stage.purpose === companyStage) {
    return purpose === ReadPurpose.Attempt && stage.attemptId !== undefined;
  }
  return purpose !== ReadPurpose.Attempt || stage.attemptId !== undefined;
}

/** Check the operation and consent fields before using the supplied stage. */
function checkedStage(input: CustodyStage | z.core.util.JSONType): CustodyStage
{
  const checked = custodyStageSchema.safeParse(input);
  if (!checked.success) {
    throw new Error('Connection stage invalid');
  }
  const stage = checked.data;
  if (stage.attemptId !== undefined || stage.attemptDigest !== undefined) {
    if (stage.attemptId !== stage.operationId || !stage.attemptDigest ||
        stage.generation !== 1 || stage.purpose === validationStage) {
      throw new Error('Connection stage invalid');
    }
  }
  return stage;
}

/** Distinguish an original object from a replacement at the same name. */
function sameIdentity(actual: ConnectionIdentity, expected: ConnectionIdentity)
{
  return actual.reference === expected.reference && actual.uid === expected.uid
    && actual.resourceVersion === expected.resourceVersion;
}
