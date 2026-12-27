/** @file Exercise consent and account checks that decide which tools a turn may use. */
import { afterEach, assert, it, onTestFinished, vi } from 'vitest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { countReads, natsFixture } from '@opencrane/nats-broker-fixture';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { envelope } from '@opencrane/event-store/model-event';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';

import { seedMemoryHistory } from '../../../support/memory/facts/memory-history-seed.ts';

type SelectionModule = typeof import('@opencrane/models/connection-selection');
type ReadSelection = SelectionModule['readConnectionSelection'];

function selectionMocks()
{
  return { read: vi.fn<ReadSelection>() };
}
const selection = vi.hoisted(selectionMocks);
type ImportOriginal = () => Promise<SelectionModule>;
async function modelsModule(importOriginal: ImportOriginal)
{
  const models = await importOriginal();
  return { ...models, readConnectionSelection: selection.read };
}
vi.mock('@opencrane/models/connection-selection', modelsModule);
afterEach(vi.resetAllMocks);

const AccountExample = {
  Verified: 'verified',
  Unavailable: 'unavailable',
  Expired: 'refresh_required',
} as const;
const assistantOwner = 'member';
const personalAssistant = 'personal';
const verified = { status: AccountExample.Verified, profileId: 'profile', profileRevision: 20,
  sequence: 30, generation: 1 };

const binding = {
  silo: 'test', apiUrl: 'https://fga.example.test', storeId: 'store', authorizationModelId: 'model',
};

async function readerFixture(ownerId: string = assistantOwner, includeExpiredOAuth = false)
{
  const reads: number[] = [];
  const creationData = { assistantId: 'assistant', ownerId, kind: personalAssistant };
  const created = envelope('test', 'assistant-assistant', 'assistant.created', creationData);
  const creation: StoredEvent = { sequence: 10, event: created };
  async function* readStream(_subject: string, from = 1)
  {
    reads.push(from);
    await Promise.resolve();
    if (from <= creation.sequence)
      yield creation;
  }
  const nats = await natsFixture();
  onTestFinished(nats.close);
  nats.store.readStream = readStream;
  const options = { store: nats.store, silo: 'test', binding, includeExpiredOAuth };
  const readers = turnToolReaders(options);
  return { readers, reads, options };
}

async function parallelReads()
{
  const fixture = await readerFixture();
  const pending = Promise.withResolvers<typeof verified>();
  selection.read.mockReturnValue(pending.promise);
  const result = fixture.readers.readSelection('member', 'server', 'assistant');
  function assistantReadStarted()
  {
    assert.deepEqual(fixture.reads, [1]);
  }
  await vi.waitFor(assistantReadStarted);
  pending.resolve(verified);
  const expected = { assistantAllowed: true, profileId: 'profile' };
  assert.include(await result, expected);
}
it('loads assistant consent while the selected account is being checked', parallelReads);

async function incrementalReads()
{
  const fixture = await readerFixture();
  selection.read.mockResolvedValue(verified);
  await fixture.readers.readSelection('member', 'server', 'assistant');
  await fixture.readers.readSelection('member', 'server', 'assistant');
  assert.deepEqual(fixture.reads, [1, 11]);
}
it('keeps the first assistant creation and reads only new events', incrementalReads);

async function refusesUnavailableAccount()
{
  const fixture = await readerFixture();
  const unavailable = { status: AccountExample.Unavailable, sequence: 31 };
  selection.read.mockResolvedValue(unavailable);
  const offer = await fixture.readers.readSelection('member', 'server', 'assistant');
  assert.isUndefined(offer);
}
it('refuses an account that is no longer verified', refusesUnavailableAccount);

async function expiredOAuthStatusOnly()
{
  const expired = { ...verified, status: AccountExample.Expired };
  selection.read.mockResolvedValue(expired);
  const turn = await readerFixture();
  const offer = await turn.readers.readSelection('member', 'server', 'assistant');
  assert.isUndefined(offer);
  const status = await readerFixture('member', true);
  function prepareOAuth()
  {
    return Promise.resolve();
  }
  const prepare = vi.fn(prepareOAuth);
  const readers = turnToolReaders({ ...status.options, preparePersonalOAuth: prepare });
  const result = await readers.readSelection('member', 'server', 'assistant');
  assert.include(result, { assistantAllowed: true, profileId: 'profile' });
  assert.lengthOf(prepare.mock.calls, 0);
}
it('counts an expired renewable account only for notices, never for a turn offer',
  expiredOAuthStatusOnly);

async function refusesAnotherOwnersAssistant()
{
  const fixture = await readerFixture('another-member');
  selection.read.mockResolvedValue(verified);
  const result = await fixture.readers.readSelection('member', 'server', 'assistant');
  assert.include(result, { assistantAllowed: false, profileId: 'profile' });
}
it('retains the refusal for another member’s personal assistant', refusesAnotherOwnersAssistant);

async function readsOnlyLaterCatalogueChecks()
{
  const nats = await natsFixture();
  onTestFinished(nats.close);
  await installMemoryPolicy(nats.store, 'test');
  await seedMemoryHistory(nats.store, nats.seed.bind(nats), 4000);
  const policy = await readToolPolicy(nats.store, 'test', 'memory');
  const reads = countReads(nats.store);
  const options = { store: nats.store, silo: 'test', binding };
  const readers = turnToolReaders(options);
  const started = performance.now();
  const first = await readers.readServer('memory');
  const second = await readers.readServer('memory');
  assert.isTrue(first?.published);
  assert.deepEqual(second, first);
  assert.isBelow(performance.now() - started, 1000);
  for (const read of reads.calls) {
    assert.strictEqual(read.fromSequence, policy.sequence + 1);
    assert.strictEqual(read.rows, 0);
  }
}
it('offers Memory tools from the checked catalogue without replaying 3500 old checks',
  readsOnlyLaterCatalogueChecks, 120_000);
