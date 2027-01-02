/** @file Verify that long event histories and slow reads do not consume the permission deadline. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/initial/mocks.ts';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import * as memoryOperations from '@opencrane/memory-operations/operations';

import type { TurnCredentials } from '../../../../src/chat/credentials/turn-credentials.types.ts';
import { seedMemoryHistory } from '../../../support/memory/facts/memory-history-seed.ts';
import {
  canary, claims, scopeId, slowAccessSubjects,
} from '../../../support/memory/delivery/initial-delivery-example.ts';
import { initialMemoryTiming } from '../../../support/memory/timing/initial-memory-timing.ts';
import {
  ActorId, GrantResource, SharedEvent, MessageField,
} from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { InitialExample, InitialTiming } from '../../../support/memory/delivery/initial/examples.ts';
import {
  setup, options, useInitialMemory, fact, prepare, state, recallRequest,
  keyOrAccessChange,
} from '../../../support/memory/delivery/initial/installation.ts';
import {
  chargeAccessPositions, credentialMessage, credentials,
} from '../../../support/memory/delivery/initial/permissions.ts';

useInitialMemory();

/** Keep slow permission history outside the final timed access check. */
async function boundedAccessHistory(subject: string)
{
  await fact();
  const read = options.store.readStream.bind(options.store);
  let now = performance.now();

  /** Report the simulated elapsed time for the current read. */
  function clock()
  {
    return now;
  }

  /** Delay only the chosen permission stream. */
  async function* slowAccessHistory(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] === subject && args[1] === 1) {
      // Charge each complete access-history read without relying on host scheduling.
      now += 600;
    }
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(clock);
  const readStreamSpy = vi.spyOn(options.store, 'readStream');
  readStreamSpy.mockImplementation(slowAccessHistory);
  const pending = await prepare();
  const loadResult = expect(pending.load());
  await loadResult.resolves.toEqual({ status: ContextExample.Loaded, dispatch: 'disabled' });
  const delivered: string[] = [];

  /** Observe what the Computer received from the checked block. */
  function consume(block: string)
  {
    delivered.push(block);
  }
  await pending.consume(consume);
  assert.equal(delivered.length, 1);
  const responseCheck = expect(delivered[0]);
  responseCheck.toContain(canary);
  const stateCheck = expect(await state());
  stateCheck.toMatchObject({ initialLoaded: true,
    references: [{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }] });
}
it.each(slowAccessSubjects)(
  'loads initial memory within the access deadline when %s history is slow', boundedAccessHistory);

/** Keep the number of permission lookups within the short access deadline. */
async function boundedAccessPositions(includeMembership: boolean)
{
  await fact();
  chargeAccessPositions(includeMembership, 50);
  const pending = await prepare();
  const loadResult = expect(pending.load());
  await loadResult.resolves.toEqual({ status: ContextExample.Loaded, dispatch: 'disabled' });
  const delivered: string[] = [];

  /** Observe what the Computer received from the checked block. */
  function consume(block: string)
  {
    delivered.push(block);
  }
  await pending.consume(consume);
  assert.equal(delivered.length, 1);
  const responseCheck = expect(delivered[0]);
  responseCheck.toContain(canary);
  const stateCheck = expect(await state());
  stateCheck.toMatchObject({ initialLoaded: true,
    references: [{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }] });
}
it.each([false, true])(
  'delivers initial memory within the access deadline with slow positions, membership=%s',
  boundedAccessPositions);

/** Finish replaying a grant before the final permission check begins. */
async function preparesGrantHistoryBeforeRelease()
{
  await fact();
  const pending = await prepare();
  await pending.load();
  const advance = chargeAccessPositions(true, 80);
  const subjects = new Set([grantStream(GrantResource.ToolServer, DeliveryExample.Server),
    grantStream(DeliveryExample.Read, scopeId)]);
  const read = options.store.readStream.bind(options.store);
  let chargedReads = 0;

  /** Delay the first read that resolves a grant. */
  async function* slowGrantHistory(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (subjects.has(args[0])) {
      // Charge the broker request even when no later events are returned.
      chargedReads += 1;
      advance(600);
    }
  }
  const readStreamSpy = vi.spyOn(options.store, 'readStream');
  readStreamSpy.mockImplementation(slowGrantHistory);
  const receive = vi.fn<(block: string) => void>();
  const consumeResult = expect(pending.consume(receive));
  await consumeResult.resolves.toBeUndefined();
  const chargedReadsResult = expect(chargedReads);
  chargedReadsResult.toBeGreaterThan(0);
  const receiveCalls = expect(receive);
  receiveCalls.toHaveBeenCalledTimes(1);
  const responseCheck = expect(receive.mock.calls[0]?.[0]);
  responseCheck.toContain(canary);
}
it('prepares grant history before starting the final Memory release check',
  preparesGrantHistoryBeforeRelease);

/** Test a slow replay while allowing unrelated turn activity. */
async function historyBeforeAccess()
{
  const readStream = options.store.readStream.bind(options.store);

  /** Record the order of history reads and access checks. */
  async function* inspect(...args: Parameters<typeof readStream>)
  {
    if (args[0] === InitialExample.Conversation && args[1] === 1) {
      const nowResult = expect(args[2]! - performance.now());
      nowResult.toBeGreaterThan(InitialTiming.AccessDeadlineMs);
    }
    yield* readStream(...args);
  }
  const readStreamSpy = vi.spyOn(options.store, 'readStream');
  readStreamSpy.mockImplementation(inspect);
  const pending = await prepare();
  await setup.append(InitialExample.Conversation, SharedEvent.TurnStarted, {
    assistantId: NativeTool.Assistant, conversationId: 'conversation', turnId: DeliveryExample.Unrelated });
  const loadResult = expect(pending.load());
  await loadResult.resolves.toEqual({ status: ContextExample.Loaded, dispatch: 'disabled' });
  const receive = vi.fn<(block: string) => void>();
  await pending.consume(receive);
  const receiveCalls = expect(receive);
  receiveCalls.toHaveBeenCalledTimes(1);
}
it('loads history outside the short check and permits unrelated turn activity', historyBeforeAccess);

/** Keep slow turn history outside credential checks and permit unrelated events. */
async function slowHistoryCredentials()
{
  await fact();
  await credentialMessage();
  const read = options.store.readStream.bind(options.store);
  let delayed = false;

  /** Delay the selected history while preserving its events. */
  async function* slowRead(...args: Parameters<typeof read>)
  {
    if (args[0] === InitialExample.Conversation && !delayed) {
      delayed = true;
      const nowResult = expect(args[2]! - performance.now());
      nowResult.toBeGreaterThan(InitialTiming.AccessDeadlineMs);
      await delay(InitialTiming.PastAccessDeadlineMs);
    }
    yield* read(...args);
  }
  const readStreamSpy = vi.spyOn(options.store, 'readStream');
  readStreamSpy.mockImplementation(slowRead);
  const sign = setup.tokens.turn.bind(setup.tokens);

  /** Interleave the requested change with signing the turn credential. */
  async function signing(input: Parameters<typeof sign>[0])
  {
    const grant = await sign(input);
    await setup.append(InitialExample.Conversation, 'message.posted', {
      conversationId: 'conversation', authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, utterance: 'Unrelated message' });
    await keyOrAccessChange(DeliveryExample.Unrelated);
    await setup.append(InitialExample.Conversation, 'file.uploaded', {
      conversationId: 'conversation', fileId: DeliveryExample.Unrelated, uploadedBy: ActorId.Alice,
        name: 'notes.txt',
      size: 5, sha256: 'a'.repeat(64), mime: 'text/plain', objectKey: 'test/conversation/unrelated' });
    return grant;
  }
  const turnSpy = vi.spyOn(setup.tokens, 'turn');
  turnSpy.mockImplementation(signing);
  const acknowledgement: TurnCredentials = {};
  await credentials(acknowledgement);
  assert.equal(delayed, true);
  const acknowledgementCheck = expect(acknowledgement);
  acknowledgementCheck.not.toHaveProperty('refused');
  const responseCheck = expect(acknowledgement['initialInput']);
  responseCheck.toContain(canary);
}
it('reads slow history before access checks and permits unrelated activity while signing',
  slowHistoryCredentials);

/** Measure preparation, load and release under both database timings. */
async function measuredInitialMemory(slowDatabase: boolean)
{
  await fact();
  const operations = vi.spyOn(memoryOperations, 'measureMemoryOperation');
  const timing = initialMemoryTiming(options, slowDatabase);
  const pending = await timing.measure('prepare', prepare);
  await timing.measure('load', pending.load);
  const received: string[] = [];

  /** Inspect each block of private input delivered by the service. */
  function receive(block: string)
  {
    received.push(block);
  }

  /** Capture the exact private input or credential released to the Computer. */
  function release()
  {
    return pending.consume(receive);
  }
  await timing.measure(InitialExample.Release, release);
  assert.equal(received.length, 1);
  const responseCheck = expect(received[0]);
  responseCheck.toContain(canary);
  const operationsCheck = expect(operations);
  operationsCheck.toHaveBeenCalledWith('initial_prepare', expect.any(Function));
  const operationsCheckAgain = expect(operations);
  operationsCheckAgain.toHaveBeenCalledWith('initial_load', expect.any(Function));
  const operationsCalls = expect(operations);
  operationsCalls.toHaveBeenCalledWith('initial_release', expect.any(Function));
}
it.each([false, true])('measures initial Memory with slow database=%s', measuredInitialMemory);

/** Keep a valid turn when saved position reads take longer. */
async function initialMemoryWithSlowerPositions()
{
  await fact();
  const pending = await prepare();
  await pending.load();
  const timing = initialMemoryTiming(options, false, 150);
  const receive = vi.fn<(block: string) => void>();

  /** Capture the exact private input or credential released to the Computer. */
  function release()
  {
    return pending.consume(receive);
  }
  await timing.measure(InitialExample.Release, release);
  const receiveCalls = expect(receive);
  receiveCalls.toHaveBeenCalledExactlyOnceWith(expect.stringContaining(canary));
}
it('releases initial Memory when all position reads take 150 ms', initialMemoryWithSlowerPositions);

/** Release a checked empty selection without inventing private facts. */
async function initialMemoryWithEmptySelection()
{
  const pending = await prepare();
  await pending.load();
  const timing = initialMemoryTiming(options, false, 150);
  const received: string[] = [];

  /** Inspect each block of private input delivered by the service. */
  function receive(block: string)
  {
    received.push(block);
  }

  /** Capture the exact private input or credential released to the Computer. */
  function release()
  {
    return pending.consume(receive);
  }
  await timing.measure(InitialExample.Release, release);
  assert.equal(received.length, 1);
  const responseCheck = expect(received[0]);
  responseCheck.toContain('"records":[]');
}
it('releases checked empty initial Memory when all position reads take 150 ms',
  initialMemoryWithEmptySelection);

/** Check personal Memory and signed access after a large event history. */
async function preparesWithLongInstallationHistory(eventCount: number)
{
  await fact();
  await seedMemoryHistory(options.store, setup.nats.seed.bind(setup.nats), eventCount);
  const timing = initialMemoryTiming(options, false);
  const pending = await timing.measure('prepare', prepare);
  await timing.measure('load', pending.load);
  let input = '';

  /** Collect the released block for comparison with the selected facts. */
  function take(block: string)
  {
    input = block;
  }

  /** Capture the exact private input or credential released to the Computer. */
  async function release()
  {
    await pending.consume(take);
  }
  await timing.measure(InitialExample.Release, release);
  const inputCheck = expect(input);
  inputCheck.toContain(canary);
  const parsed = recallRequest('measured-signed-access');

  /** Perform the final signed check after rebuilding a long installation history. */
  function signedAccess()
  {
    return memoryRights(options.store, options.binding, claims, parsed,
      performance.now() + InitialTiming.AccessDeadlineMs);
  }
  const started = performance.now();
  const rights = await timing.measure('signed', signedAccess);
  assert.equal(rights.scope.scopeId, scopeId);
  assert.ok(performance.now() - started < InitialTiming.AccessDeadlineMs);
}
it.each([1500, 4000])('prepares personal Memory with %i installation events',
  preparesWithLongInstallationHistory, InitialTiming.HistoryTimeoutMs);
