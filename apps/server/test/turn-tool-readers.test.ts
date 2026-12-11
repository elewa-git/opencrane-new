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

function readerFixture(ownerId = 'member', includeExpiredOAuth = false) {
  const reads: number[] = [];
  const creationData = { assistantId: 'assistant', ownerId, kind: 'personal' };
  const created = envelope('test', 'assistant-assistant', 'assistant.created', creationData);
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
  const options = { store, silo: 'test', binding, includeExpiredOAuth };
  const readers = turnToolReaders(options);
  return { readers, reads, options };
}

async function parallelReads() {
  const fixture = readerFixture();
  const pending = Promise.withResolvers<typeof verified>();
  selection.read.mockReturnValue(pending.promise);
  const result = fixture.readers.readSelection('member', 'server', 'assistant');
  function assistantReadStarted() {
    expect(fixture.reads).toEqual([1]);
  }
  await vi.waitFor(assistantReadStarted);
  pending.resolve(verified);
  const expected = { assistantAllowed: true, profileId: 'profile' };
  expect(await result).toMatchObject(expected);
}
it('loads assistant consent while the selected account is being checked', parallelReads);

async function incrementalReads() {
  const fixture = readerFixture();
  selection.read.mockResolvedValue(verified);
  await fixture.readers.readSelection('member', 'server', 'assistant');
  await fixture.readers.readSelection('member', 'server', 'assistant');
  expect(fixture.reads).toEqual([1, 11]);
}
it('keeps the first assistant creation and reads only new events', incrementalReads);

async function refusesUnavailableAccount() {
  const fixture = readerFixture();
  const unavailable = { status: 'unavailable', sequence: 31 };
  selection.read.mockResolvedValue(unavailable);
  expect(await fixture.readers.readSelection('member', 'server', 'assistant')).toBeUndefined();
}
it('refuses an account that is no longer verified', refusesUnavailableAccount);

async function expiredOAuthStatusOnly() {
  const expired = { ...verified, status: 'refresh_required' };
  selection.read.mockResolvedValue(expired);
  const turn = readerFixture();
  expect(await turn.readers.readSelection('member', 'server', 'assistant')).toBeUndefined();
  const status = readerFixture('member', true);
  function prepareOAuth() {
    return Promise.resolve();
  }
  const prepare = vi.fn(prepareOAuth);
  const readers = turnToolReaders({ ...status.options, preparePersonalOAuth: prepare });
  const result = await readers.readSelection('member', 'server', 'assistant');
  expect(result).toMatchObject({ assistantAllowed: true, profileId: 'profile' });
  expect(prepare).not.toHaveBeenCalled();
}
it('counts an expired renewable account only for notices, never for a turn offer',
  expiredOAuthStatusOnly);

async function refusesAnotherOwnersAssistant() {
  const fixture = readerFixture('another-member');
  selection.read.mockResolvedValue(verified);
  const result = await fixture.readers.readSelection('member', 'server', 'assistant');
  expect(result).toMatchObject({ assistantAllowed: false, profileId: 'profile' });
}
it('retains the refusal for another member’s personal assistant', refusesAnotherOwnersAssistant);
