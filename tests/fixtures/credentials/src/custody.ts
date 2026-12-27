/** @file Run a temporary local Secret service for credential creation, recovery and removal checks. */
import { once } from 'node:events';
import { rm, mkdtemp } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { expect } from 'vitest';
import { z } from 'zod';
import { connectionCustody } from '@opencrane/secrets/connection-custody';


import { requestBody } from './request.ts';

/** Use the exact wire format that the local Secret service accepts and returns. */
const SecretWire = {
  apiVersion: 'v1',
  secretKind: 'Secret',
  opaqueType: 'Opaque',
  uid: 'uid-original',
  resourceVersion: '1',
  nextVersion: '2',
  finalizer: 'fixture.test/retain',
  deletionTimestamp: '2026-10-10T00:00:00Z',
  firstPage: '',
  collection: '/secrets',
  host: 'http://localhost',
  managedBy: 'app.kubernetes.io/managed-by=opencrane-server',
} as const;

/** Provide the same synthetic input to create and restart checks. */
export const material = 'synthetic-custody-material';

/** Encrypt test copies using a fixed disposable key that survives a local restart. */
export const keyring = { currentKeyId: 'fixture', keys: { fixture: Buffer.alloc(32, 7) } };

const text = z.string();
const finalizers = z.array(text);
const secretSchema = z.object({
  apiVersion: z.literal(SecretWire.apiVersion),
  kind: z.literal(SecretWire.secretKind),
  immutable: z.literal(true),
  type: z.literal(SecretWire.opaqueType),
  metadata: z.object({
    name: z.string(),
    namespace: z.string(),
    uid: text.default(SecretWire.uid),
    resourceVersion: text.default(SecretWire.resourceVersion),
    labels: z.record(z.string(), z.string()),
    annotations: z.record(z.string(), z.string()),
    finalizers: finalizers.optional(),
    deletionTimestamp: text.optional(),
  }),
  data: z.object({ token: z.string() }),
});

type Secret = z.infer<typeof secretSchema>;

const deleteSchema = z.object({
  preconditions: z.strictObject({ uid: z.string(), resourceVersion: z.string() }),
});

type Preconditions = z.infer<typeof deleteSchema>['preconditions'];
const directories: string[] = [];
const servers: ReturnType<typeof createServer>[] = [];

/** Close every temporary service and remove durable copies, including failed test attempts. */
export async function closeServers()
{
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  }
}

/** Keep each test's private copies and injected faults in its own loopback service. */
class SecretService
{
  current: Secret | undefined;
  readonly secrets = new Map<string, Secret>();
  readonly pages: number[] = [];
  readonly listings: string[] = [];
  readonly listedNames: string[] = [];
  readonly removals: { name: string; preconditions: Preconditions }[] = [];
  creates = 0;
  deletes = 0;
  loseCreate = false;
  changeOnDelete = false;
  readsUnavailable = false;
  finalise = false;
  failRemovalRead = false;
  unavailable = false;
  preconditions: Preconditions | undefined;
  listAction: (() => Promise<void>) | undefined;
  readAction: (() => void) | undefined;
  listFailures = 0;
  deleteFailure = false;
  deleteAttempts = 0;
  activeLists = 0;
  maximumLists = 0;

  /** Send a request to the right step, including failures that apply before any body arrives. */
  async handle(request: IncomingMessage, response: ServerResponse)
  {
    if (this.unavailable || (this.readsUnavailable && request.method === 'GET')) {
      response.writeHead(503);
      response.end(material);
      return;
    }
    const url = new URL(request.url!, SecretWire.host);
    if (request.method === 'GET' && url.pathname.endsWith(SecretWire.collection)) {
      await this.list(url, response);
      return;
    }
    if (request.method !== 'POST') {
      const segments = url.pathname.split('/');
      this.current = this.secrets.get(segments.at(-1)!);
    }
    const body = await requestBody(request);
    if (request.method === 'POST') {
      this.create(body, request, response);
      return;
    }
    if (request.method === 'DELETE') {
      this.remove(body, response);
      return;
    }
    if (!this.current) {
      response.writeHead(404);
      response.end(material);
      return;
    }
    if (request.method === 'GET') {
      this.readAction?.();
    }
    this.reply(response);
  }

  /** Return the current private copy after any queued read hook has run. */
  private reply(response: ServerResponse)
  {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(this.current));
  }

  /** Record pagination and concurrent requests so cleanup tests can observe both. */
  private async list(url: URL, response: ServerResponse)
  {
    const after = url.searchParams.get('continue') ?? SecretWire.firstPage;
    this.listings.push(after);
    this.activeLists += 1;
    this.maximumLists = Math.max(this.maximumLists, this.activeLists);
    await this.listAction?.();
    this.activeLists -= 1;
    if (this.listFailures > 0) {
      this.listFailures -= 1;
      response.writeHead(503);
      response.end(material);
      return;
    }
    const limit = Number(url.searchParams.get('limit'));
    const selectorCheck = expect(url.searchParams.get('labelSelector'));
    selectorCheck.toBe(SecretWire.managedBy);
    const limitCheck = expect(limit);
    limitCheck.toBeGreaterThan(0);
    const limitCheck2 = expect(limit);
    limitCheck2.toBeLessThanOrEqual(25);
    const items: Secret[] = [];
    const names = [...this.secrets.keys()];
    names.sort();
    for (const name of names) {
      if (name > after && items.length < limit) {
        items.push(this.secrets.get(name)!);
        this.listedNames.push(name);
      }
    }
    this.pages.push(items.length);
    let continuation: string = SecretWire.firstPage;
    if (items.length === limit) {
      continuation = items.at(-1)!.metadata.name;
    }
    const page = { items, metadata: { continue: continuation } };
    response.end(JSON.stringify(page));
  }

  /** Store one immutable copy before optionally dropping the response. */
  private create(body: string, request: IncomingMessage, response: ServerResponse)
  {
    const parsed = secretSchema.parse(JSON.parse(body));
    if (this.secrets.has(parsed.metadata.name)) {
      response.writeHead(409);
      response.end(material);
      return;
    }
    parsed.metadata.uid = SecretWire.uid;
    parsed.metadata.resourceVersion = SecretWire.resourceVersion;
    if (this.finalise) {
      parsed.metadata.finalizers = [SecretWire.finalizer];
    }
    this.current = parsed;
    this.secrets.set(parsed.metadata.name, parsed);
    this.creates += 1;
    if (this.loseCreate) {
      this.loseCreate = false;
      request.socket.destroy();
      return;
    }
    this.reply(response);
  }

  /** Capture the requested identity and simulate a version race or a delayed deletion. */
  private remove(body: string, response: ServerResponse)
  {
    this.preconditions = deleteSchema.parse(JSON.parse(body)).preconditions;
    this.deleteAttempts += 1;
    if (this.deleteFailure) {
      response.writeHead(503);
      response.end(material);
      return;
    }
    const secret = this.current!;
    const removal = { name: secret.metadata.name, preconditions: this.preconditions };
    this.removals.push(removal);
    if (this.changeOnDelete) {
      secret.metadata.resourceVersion = SecretWire.nextVersion;
      response.writeHead(409);
      response.end(material);
      return;
    }
    this.deletes += 1;
    if (secret.metadata.finalizers?.length) {
      secret.metadata.deletionTimestamp = SecretWire.deletionTimestamp;
      secret.metadata.resourceVersion = SecretWire.nextVersion;
      response.end(JSON.stringify(secret));
      return;
    }
    this.secrets.delete(secret.metadata.name);
    this.current = undefined;
    if (this.failRemovalRead) {
      this.readsUnavailable = true;
    }
    response.end('{}');
  }
}

/** Start a fresh service and let the account client reopen the same local journal. */
export async function fixture()
{
  const service = new SecretService();
  /** Keep the HTTP listener synchronous while serving the request. */
  function listener(request: IncomingMessage, response: ServerResponse)
  {
    void service.handle(request, response);
  }
  const server = createServer(listener);
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Fixture unavailable');
  const port = address.port;
  const directory = await mkdtemp(`${tmpdir()}/connection-stage-`);
  directories.push(directory);
  const apiUrl = `http://127.0.0.1:${port}`;
  /** Reopen the same journal and synthetic key after a client restart. */
  function restart()
  {
    return connectionCustody(apiUrl, 'custody', keyring, directory);
  }
  return controls(service, restart, directory, apiUrl);
}

/** Expose live counters and fault controls without handing tests the HTTP server itself. */
function controls(service: SecretService, restart: () => ReturnType<typeof connectionCustody>,
  directory: string, apiUrl: string)
{
  return {
    custody: restart(),
    restart,
    directory,
    apiUrl,
    pages: service.pages,
    secrets: service.secrets,
    listings: service.listings,
    listedNames: service.listedNames,
    removals: service.removals,
    /** Report the greatest number of concurrent page reads. */
    get maximumLists()
    {
      return service.maximumLists;
    },
    /** Include delete requests that failed before removal. */
    get deleteAttempts()
    {
      return service.deleteAttempts;
    },
    /** Expose the currently selected private copy for test changes. */
    get secret()
    {
      return service.current!;
    },
    /** Count writes even if a client never received their response. */
    get creates()
    {
      return service.creates;
    },
    /** Count accepted delete requests including pending finalisation. */
    get deletes()
    {
      return service.deletes;
    },
    /** Report the exact identity in the last deletion request. */
    get preconditions()
    {
      return service.preconditions;
    },
    ...faults(service),
  };
}

/** Change only the next service response requested by a test. */
function faults(service: SecretService)
{
  return {
    /** Run an action while listing one page of private copies. */
    onList(action: () => Promise<void>)
    {
      service.listAction = action;
    },
    /** Run an action immediately before returning a private copy. */
    onRead(action: () => void)
    {
      service.readAction = action;
    },
    /** Fail the specified number of page requests before restoring service. */
    failLists(count: number)
    {
      service.listFailures = count;
    },
    /** Choose whether the service accepts deletion requests. */
    failDeletes(failed: boolean)
    {
      service.deleteFailure = failed;
    },
    /** Drop the response after recording the next private copy. */
    loseCreate()
    {
      service.loseCreate = true;
    },
    /** Simulate a concurrent change before the next removal. */
    changeOnDelete()
    {
      service.changeOnDelete = true;
    },
    /** Make the entire service unavailable. */
    fail()
    {
      service.unavailable = true;
    },
    /** Refuse reads while leaving writes available. */
    failReads()
    {
      service.readsUnavailable = true;
    },
    /** Allow the test to resume reading after an outage. */
    restoreReads()
    {
      service.readsUnavailable = false;
    },
    /** Keep a copy until the test releases its finaliser. */
    retainWithFinaliser()
    {
      service.finalise = true;
    },
    /** Reject the read that checks whether a deletion succeeded. */
    failRemovalRead()
    {
      service.failRemovalRead = true;
    },
    /** Complete the pending removal and clear the current selection. */
    finishDeletion()
    {
      service.secrets.clear();
      service.current = undefined;
    },
  };
}
