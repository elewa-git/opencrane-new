import { strictEqual } from 'node:assert/strict';
import { rename } from 'node:fs/promises';

import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { memoryWrittenEventSchema } from '@opencrane/events-memory-records';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';

import {
  append, cleanup, directory, forget, get, keys, nats, path, projection, remember, runner,
  setup, write,
} from '../../support/memory/http/server.ts';
import { FactSample, OutcomeSample, ScopeSample } from '../../support/memory/http/examples.ts';

vi.mock('node:fs', { spy: true });

beforeAll(setup, 120_000);
afterAll(cleanup);

it.each(['destroyed', 'missing'] as const)(
  'checks a %s ancestor before accepting a derived fact', ancestor);

it('keeps an earlier dependency after a later write omits it', history);

it('returns safe status for an erased consumed command without decrypting it', erased);

it('keeps the first revision expiry when a repeated write removes it', repeatedExpiry);

it('refuses a superseded input and keeps its consumed command', superseded);

async function lineageFact(memoryId: string, dependsOn: { scopeId: string;
  memoryId: string; revision: number }[])
{
  const record = await write('bob', 'person', memoryId);
  const saved = memoryWrittenEventSchema.parse(record);
  const data = { ...saved.data, dependsOn };
  await append(saved.subject, 'memory.written', data);
  return { scopeId: data.scopeId, memoryId, revision: 1 };
}

async function ancestor(kind: typeof FactSample.Destroyed | typeof FactSample.Missing)
{
  const root = await lineageFact(`root-${kind}`, []);
  const child = await lineageFact(`child-${kind}`, [root]);
  const leaf = await lineageFact(`leaf-${kind}`, [child]);
  const identity = { silo: 'acme', scopeKind: ScopeSample.Person, ownerId: 'bob', ...root };
  let missingPath: string | undefined;
  if (kind === FactSample.Destroyed) {
    keys.delete(identity);
  } else {
    const keyId = keys.provision(identity);
    missingPath = `${directory}/${keyId.slice(4)}`;
    await rename(missingPath, `${directory}/ancestor-backup`);
  }
  const before = await nats.store.head(`scope-${root.scopeId}`);
  const response = await remember('bob', 'person', `derived-${kind}`, 'bob',
    { extra: { dependsOn: [leaf] } });
  if (missingPath !== undefined) {
    await rename(`${directory}/ancestor-backup`, missingPath);
  }
  const expectedStatus = kind === FactSample.Destroyed ? 409 : 503;
  strictEqual(response.statusCode, expectedStatus);
  strictEqual(await nats.store.head(`scope-${root.scopeId}`), before);
}

async function history()
{
  const root = await lineageFact('historical-root', []);
  const child = await lineageFact('historical-child', [root]);
  await lineageFact('historical-child', []);
  keys.delete({ silo: 'acme', scopeKind: ScopeSample.Person, ownerId: 'bob', ...root });
  const response = await remember('bob', 'person', 'historical-copy', 'bob', { extra: { dependsOn: [child] } });
  strictEqual(response.statusCode, 409);
}

async function erased()
{
  const saved = await remember('bob', 'person', 'erased-command');
  const recordSchema = z.object({ memoryId: z.string() });
  const receipt = recordSchema.parse(saved.json());
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  keys.delete({ silo: 'acme', scopeId, scopeKind: ScopeSample.Person, ownerId: 'bob',
    memoryId: receipt.memoryId, revision: 1 });
  await runner.run(projection);
  const status = await get(`${path('bob')}/changes/erased-command`);
  const statusBodyShape = expect(status.json());
  statusBodyShape.toMatchObject({ outcome: OutcomeSample.Saved, contentStatus: FactSample.Erased });
  const changed = await remember('bob', 'person', 'erased-command', 'bob', { extra: { text: 'New text' } });
  const changedBodyValue = expect(changed.json());
  changedBodyValue.toEqual(status.json());
}

async function superseded()
{
  const saved = await remember('bob', 'person', 'superseded-command');
  await runner.run(projection);
  const recordSchema = z.object({ memoryId: z.string() });
  const receipt = recordSchema.parse(saved.json());
  const scopeId = memoryScopeId('acme', 'person', 'bob');
  const identity = { silo: 'acme', scopeId, scopeKind: ScopeSample.Person, ownerId: 'bob',
    memoryId: receipt.memoryId, revision: 1 };
  const encrypted = keys.encrypt(identity, 'Superseded text stays private');
  await append(`scope-${scopeId}`, 'memory.corrected', { scopeId,
    memoryId: receipt.memoryId, ...encrypted });
  const dependency = { scopeId, memoryId: receipt.memoryId, revision: 1 };
  const copy = await remember('bob', 'person', 'superseded-copy', 'bob', { extra: { dependsOn: [dependency] } });
  strictEqual(copy.statusCode, 409);
  const repeat = await remember('bob', 'person', 'superseded-command');
  const repeatBodyShape = expect(repeat.json());
  repeatBodyShape.toMatchObject({ outcome: OutcomeSample.Saved, contentStatus: FactSample.Superseded });
  strictEqual((await forget(receipt.memoryId, 'legacy-correction-forget')).statusCode, 409);
}

async function repeatedExpiry()
{
  const record = await write('bob', 'person', 'expired-repeat', undefined,
    { expiresAt: '2029-01-01T00:00:00Z' });
  const saved = memoryWrittenEventSchema.parse(record);
  const data = { ...saved.data, expiresAt: null };
  await append(saved.subject, 'memory.written', data);
  await runner.run(projection);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    const dependency = { scopeId: data.scopeId, memoryId: data.memoryId, revision: 1 };
    const copy = await remember('bob', 'person', 'expired-repeat-copy', 'bob',
      { extra: { dependsOn: [dependency] } });
    strictEqual(copy.statusCode, 409);
    const status = await get(`${path('bob')}/changes/${record.commandId}`);
    const statusBodyShape = expect(status.json());
    statusBodyShape.toMatchObject({ outcome: OutcomeSample.Saved, contentStatus: OutcomeSample.Invalid });
    const retry = await remember('bob', 'person', record.commandId, 'bob', { extra: { text: 'Changed text' } });
    const retryBodyValue = expect(retry.json());
    retryBodyValue.toEqual(status.json());
  } finally {
    vi.useRealTimers();
  }
}
