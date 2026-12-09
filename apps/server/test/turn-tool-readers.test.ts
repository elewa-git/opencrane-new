import { afterEach, expect, it, vi } from 'vitest';
import { systemClock, type EventStore, type StoredEvent } from '@opencrane/event-store';
import { envelope } from '@opencrane/models';
import { turnToolReaders } from '../src/chat/turn-tool-readers.ts';

function selectionMocks() {
  return { read: vi.fn() };
}
const selection = vi.hoisted(selectionMocks);
type ImportOriginal = <T>() => Promise<T>;
async function modelsModule(importOriginal: ImportOriginal) {
  const models = await importOriginal<typeof import('@opencrane/models')>();
  return { ...models, readConnectionSelection: selection.read };
}
vi.mock('@opencrane/models', modelsModule);
afterEach(vi.resetAllMocks);

const verified = { status: 'verified', profileId: 'profile', profileRevision: 20,
  sequence: 30, generation: 1 };

function readerFixture() {
  const reads: number[] = [];
  const created = envelope('test', 'assistant-assistant', 'assistant.created',
    { assistantId: 'assistant', ownerId: 'member', kind: 'personal' });
  const creation: StoredEvent = { sequence: 10, event: created };
  async function* readStream(_subject: string, from = 1) {
    reads.push(from);
    await Promise.resolve();
    if (from <= creation.sequence) yield creation;
  }
  // Supply only the store methods used by account and assistant reads.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Test the real summary reader.
  const store = { readStream, clock: systemClock } as EventStore;
  const binding = { silo: 'test', apiUrl: 'https://fga.example.test',
    storeId: 'store', authorizationModelId: 'model' };
  const readers = turnToolReaders({ store, silo: 'test', binding });
  return { readers, reads };
}

it('loads assistant consent while the selected account is being checked', async function parallelReads() {
  const fixture = readerFixture();
  const pending = Promise.withResolvers<typeof verified>();
  selection.read.mockReturnValue(pending.promise);
  const result = fixture.readers.readSelection('member', 'server', 'assistant');
  await vi.waitFor(function assistantReadStarted() {
    expect(fixture.reads).toEqual([1]);
  });
  pending.resolve(verified);
  expect(await result).toMatchObject({ assistantAllowed: true, profileId: 'profile' });
});

it('keeps the first assistant creation and reads only new events', async function incrementalReads() {
  const fixture = readerFixture();
  selection.read.mockResolvedValue(verified);
  await fixture.readers.readSelection('member', 'server', 'assistant');
  await fixture.readers.readSelection('member', 'server', 'assistant');
  expect(fixture.reads).toEqual([1, 11]);
});

it('refuses an account that is no longer verified', async function refusesUnavailableAccount() {
  const fixture = readerFixture();
  selection.read.mockResolvedValue({ status: 'unavailable', sequence: 31 });
  expect(await fixture.readers.readSelection('member', 'server', 'assistant')).toBeUndefined();
});
