/** @file Run a temporary local Secret service for credential creation, recovery and removal checks. */
import { once } from 'node:events';
import { rm, mkdtemp } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { expect } from 'vitest';
import { z } from 'zod';
import { connectionCustody } from '@opencrane/secrets/connection-custody';

export const material = 'synthetic-custody-material';

export const keyring = { currentKeyId: 'fixture', keys: { fixture: Buffer.alloc(32, 7) } };

const secretSchema = z.object({
  apiVersion: z.literal('v1'), kind: z.literal('Secret'),
  immutable: z.literal(true), type: z.literal('Opaque'),
  metadata: z.object({ name: z.string(), namespace: z.string(),
    uid: z.string().default('uid-original'), resourceVersion: z.string().default('1'),
    labels: z.record(z.string(), z.string()), annotations: z.record(z.string(), z.string()),
    finalizers: z.array(z.string()).optional(), deletionTimestamp: z.string().optional() }),
  data: z.object({ token: z.string() }),
});

type Secret = z.infer<typeof secretSchema>;

const deleteSchema = z.object({ preconditions: z.unknown() });

const directories: string[] = [];

const servers: ReturnType<typeof createServer>[] = [];

export async function closeServers() {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
  }
}

export async function fixture() {
  let secret: Secret | undefined;
  const secrets = new Map<string, Secret>();
  const pages: number[] = [];
  let creates = 0;
  let deletes = 0;
  let loseCreate = false;
  let changeOnDelete = false;
  let readsUnavailable = false;
  let finalise = false;
  let failRemovalRead = false;
  let unavailable = false;
  let preconditions: unknown;
  const listings: string[] = [];
  const listedNames: string[] = [];
  const removals: { name: string; preconditions: unknown }[] = [];
  let listAction: (() => Promise<void>) | undefined;
  let readAction: (() => void) | undefined;
  let listFailures = 0;
  let deleteFailure = false;
  let deleteAttempts = 0;
  let activeLists = 0;
  let maximumLists = 0;
  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (unavailable || (readsUnavailable && request.method === 'GET')) {
      response.writeHead(503).end(material);
      return;
    }
    const url = new URL(request.url!, 'http://localhost');
    if (request.method === 'GET' && url.pathname.endsWith('/secrets')) {
      listings.push(url.searchParams.get('continue') ?? '');
      activeLists += 1;
      maximumLists = Math.max(maximumLists, activeLists);
      await listAction?.();
      activeLists -= 1;
      if (listFailures > 0) {
        listFailures -= 1;
        response.writeHead(503).end(material);
        return;
      }
      const limit = Number(url.searchParams.get('limit'));
      expect(url.searchParams.get('labelSelector')).toBe(
        'app.kubernetes.io/managed-by=opencrane-server');
      expect(limit).toBeGreaterThan(0);
      expect(limit).toBeLessThanOrEqual(25);
      const after = url.searchParams.get('continue') ?? '';
      const items: Secret[] = [];
      const names = [...secrets.keys()];
      names.sort();
      for (const name of names) {
        if (name > after && items.length < limit) {
          items.push(secrets.get(name)!);
          listedNames.push(name);
        }
      }
      pages.push(items.length);
      let continuation = '';
      if (items.length === limit) {
        continuation = items.at(-1)!.metadata.name;
      }
      response.end(JSON.stringify({ items, metadata: { continue: continuation } }));
      return;
    }
    if (request.method !== 'POST') {
      const segments = url.pathname.split('/');
      secret = secrets.get(segments.at(-1)!);
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk)) throw new Error('Fixture request invalid');
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks).toString();
    if (request.method === 'POST') {
      const raw: unknown = JSON.parse(body);
      const parsed = secretSchema.parse(raw);
      if (secrets.has(parsed.metadata.name)) {
        response.writeHead(409).end(material);
        return;
      }
      parsed.metadata.uid = 'uid-original';
      parsed.metadata.resourceVersion = '1';
      if (finalise) {
        parsed.metadata.finalizers = ['fixture.test/retain'];
      }
      secret = parsed;
      secrets.set(parsed.metadata.name, parsed);
      creates += 1;
      if (loseCreate) {
        loseCreate = false;
        request.socket.destroy();
        return;
      }
    }
    if (request.method === 'DELETE') {
      const raw: unknown = JSON.parse(body);
      preconditions = deleteSchema.parse(raw).preconditions;
      deleteAttempts += 1;
      if (deleteFailure) {
        response.writeHead(503).end(material);
        return;
      }
      removals.push({ name: secret!.metadata.name, preconditions });
      if (changeOnDelete) {
        secret!.metadata.resourceVersion = '2';
        response.writeHead(409).end(material);
        return;
      }
      deletes += 1;
      if (secret?.metadata.finalizers?.length) {
        secret.metadata.deletionTimestamp = '2026-10-10T00:00:00Z';
        secret.metadata.resourceVersion = '2';
        response.end(JSON.stringify(secret));
        return;
      }
      secrets.delete(secret!.metadata.name);
      secret = undefined;
      if (failRemovalRead) {
        readsUnavailable = true;
      }
      response.end('{}');
      return;
    }
    if (!secret) {
      response.writeHead(404).end(material);
      return;
    }
    if (request.method === 'GET') {
      readAction?.();
    }
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(secret));
  }
  function listener(request: IncomingMessage, response: ServerResponse) {
    void handle(request, response);
  }
  const server = createServer(listener);
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture unavailable');
  const port = address.port;
  const directory = await mkdtemp(`${tmpdir()}/connection-stage-`);
  directories.push(directory);
  function restart() {
    return connectionCustody(`http://127.0.0.1:${port}`, 'custody', keyring, directory);
  }
  const custody = restart();
  return { custody, restart, directory, pages, secrets, listings, listedNames, removals,
    get maximumLists() { return maximumLists; }, get deleteAttempts() { return deleteAttempts; },
    onList(action: () => Promise<void>) { listAction = action; },
    onRead(action: () => void) { readAction = action; },
    failLists(count: number) { listFailures = count; },
    failDeletes(failed: boolean) { deleteFailure = failed; }, apiUrl: `http://127.0.0.1:${port}`,
    get secret() { return secret!; }, get creates() { return creates; },
    get deletes() { return deletes; }, get preconditions() { return preconditions; },
    loseCreate() { loseCreate = true; }, changeOnDelete() { changeOnDelete = true; },
    fail() { unavailable = true; },
    failReads() { readsUnavailable = true; }, restoreReads() { readsUnavailable = false; },
    retainWithFinaliser() { finalise = true; }, failRemovalRead() { failRemovalRead = true; },
    finishDeletion() { secrets.clear(); secret = undefined; } };
}
