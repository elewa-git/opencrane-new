import { stalledStorage } from '../../support/recovery/stalled-storage.ts';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { FileUnavailable } from '@opencrane/files-submission/refusals';
import { storageClient } from '@opencrane/files-storage';

function unavailableStorage(_request: IncomingMessage, response: ServerResponse) {
  response.writeHead(503);
  response.end('Private service diagnostic');
}

async function serviceUnavailableStatus() {
  const server = createServer(unavailableStorage);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Object-store fixture has no port');
  }
  const directory = await mkdtemp(`${tmpdir()}/storage-refusal-`);
  const leaseFile = `${directory}/lease`;
  const lease = {
    accessKey: 'disposable-test', secretKey: 'disposable-test', sessionToken: 'disposable-test',
    expiresAt: Date.now() + 60_000,
  };
  await writeFile(leaseFile, JSON.stringify(lease), { mode: 0o600 });
  const client = storageClient(`http://127.0.0.1:${address.port}`, leaseFile);
  try {
    const download = client.getObject('files', 'notes.txt');
    await expect(download).rejects.toBeInstanceOf(FileUnavailable);
    await expect(download).rejects.toMatchObject({ kind: 'object_store', statusCode: 503 });
  } finally {
    server.close();
    await once(server, 'close');
    await rm(directory, { recursive: true, force: true });
  }
}

it('marks the object service HTTP 503 before the SDK loses its status', serviceUnavailableStatus);

const oversizedBodies = ['error-large', 'region-large'];
async function refusesOversizedBody(fault: string) {
  const storage = await stalledStorage(fault);
  try {
    const download = storage.client.getObject('files', 'notes.txt');
    const refused = expect(download).rejects.toBeInstanceOf(Error);
    const closed = expect.poll(storage.closed, { timeout: 1_000 }).toBe(true);
    await Promise.all([refused, closed]);
  } finally {
    await storage.close();
  }
}
it.each(oversizedBodies)('bounds SDK buffering for %s', refusesOversizedBody);

const createdPutFaults = [
  ['bucket', 'put-created-large'],
  ['object', 'put-created-large'],
  ['bucket', 'put-created-unfinished'],
  ['object', 'put-created-unfinished'],
];
async function boundsUnexpectedPut(operation: string, fault: string) {
  const storage = await stalledStorage(fault);
  let completed = false;
  async function write() {
    if (operation === 'bucket') {
      await storage.client.makeBucket('files');
    } else {
      await storage.client.putObject('files', 'notes.txt', Buffer.from('private-canary'));
    }
    completed = true;
  }
  const timeoutMs = 2_000;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const pending = storage.client.withBounds({ signal, timeoutMs }, write);
    const refused = expect(pending).rejects.toBeInstanceOf(Error);
    let closeWithinMs = 3_000;
    if (fault.endsWith('large')) closeWithinMs = 1_000;
    const closed = expect.poll(storage.closed, { timeout: closeWithinMs }).toBe(true);
    await Promise.all([refused, closed]);
    expect(completed).toBe(false);
  } finally {
    await storage.close();
  }
}
it.each(createdPutFaults)('bounds an unexpected 201 %s PUT with %s', boundsUnexpectedPut);
