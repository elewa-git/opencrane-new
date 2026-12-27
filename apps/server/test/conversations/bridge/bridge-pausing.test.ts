/** @file Verify how Server records and rebuilds a desktop pause from the supervisor's proof. */

import assert from 'node:assert/strict';

import { afterEach, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/event-store/testing';
import { readComputerControl } from '@opencrane/auth/computer-summary';
import { envelope } from '@opencrane/event-store/model-event';
import { savePausing, savePaused, saveFailed } from '@opencrane/computers-control-pausing/writer';

import {
  bridgeQuiet, computerSubject, ControlPhase, controlRequested, controlTimeout, executorStop,
  TakeoverRecord,
} from '../../computers/control/examples.ts';
import { MessageField, WorkStatus } from '../examples.ts';

type PauseOutcome = typeof ControlPhase.Paused | typeof ControlPhase.Failed;

const appendConflict = 'conflict';
const proofComplete = 'complete';
const proofUnavailable = 'unavailable';
const executorExited = 'exited';

let cleanup: (() => Promise<void>) | undefined;

async function closeFixture()
{
  vi.restoreAllMocks();
  const close = cleanup;
  cleanup = undefined;
  await close?.();
}

afterEach(closeFixture);

async function setup(affectedTurnIds = ['first', 'second'])
{
  const test = await natsFixture();
  cleanup = test.close.bind(test);
  const binding = { generation: 1, podUid: 'pod', takeoverId: 'takeover', affectedTurnIds };
  const intent = { ...binding, computerId: 'computer', assistantId: 'assistant',
    conversationId: 'chat', requesterId: 'alice', requesterEventId: 'first',
    leaseId: 'takeover', reason: controlRequested };
  await test.seed([envelope('test', computerSubject, TakeoverRecord.Requested, intent)]);
  const control = await readComputerControl(test.store, 'test', 'assistant');
  if (!control || control.phase !== ControlPhase.Requested)
    throw new Error('Missing request');
  const requested = control;
  const position = await test.store.head(computerSubject);
  const receipt = { kind: executorStop, ...binding, epoch: 'supervisor-epoch',
    executionQuiet: true, executionInventory: [], desktopInventory: [], quietProof: proofComplete,
    controlEnabled: false };
  function save(report: z.core.util.JSONType)
  {
    const evidence = { bridgeEpoch: 'bridge-epoch', report };
    return savePausing(test.store, 'test', requested, position, evidence);
  }
  return { ...test, requested, position, receipt, save };
}

const requiredFields = ['kind', 'generation', 'podUid', 'takeoverId', 'affectedTurnIds',
  'epoch', 'executionQuiet', 'executionInventory', 'desktopInventory', 'quietProof', 'controlEnabled'];
async function refusesMissingField(field: string)
{
  const test = await setup();
  const receipt: Record<string, z.core.util.JSONType> = { ...test.receipt };
  delete receipt[field];
  const append = vi.spyOn(test.store, 'append');
  await assert.rejects(test.save(receipt));
  assert.equal(append.mock.calls.length, 0);
  assert.equal(await test.store.head(computerSubject), test.position);
}
it.each(requiredFields)('requires the single supervisor field %s before appending',
  refusesMissingField);

async function refusesWrongKind()
{
  const test = await setup();
  const append = vi.spyOn(test.store, 'append');
  const wrongReceipt = { ...test.receipt, kind: bridgeQuiet };
  await assert.rejects(test.save(wrongReceipt));
  assert.equal(append.mock.calls.length, 0);
  assert.equal(await test.store.head(computerSubject), test.position);
}
it('refuses a receipt from a different operation before appending', refusesWrongKind);

async function checksReadBack(missing: boolean)
{
  const test = await setup();
  const append = test.store.append.bind(test.store);
  async function wrongReply(...args: Parameters<typeof append>)
  {
    const result = await append(...args);
    if (result.status !== WorkStatus.Appended)
      return result;
    const sequence = missing ? result.sequence + 1 : test.position;
    return { ...result, sequence };
  }
  const observedAppend = vi.spyOn(test.store, 'append');
  observedAppend.mockImplementation(wrongReply);
  const failure = { message: 'Stop unavailable' };
  await assert.rejects(test.save(test.receipt), failure);
  // Confirm the append happened, but its reply did not prove which event was saved.
  assert.equal(await test.store.head(computerSubject), test.position + 1);
}
it.each([false, true])('refuses mismatched read-back with a missing event: %s', checksReadBack);

async function refusesAppend()
{
  const test = await setup();
  const result = { status: appendConflict } as const;
  const observedAppend = vi.spyOn(test.store, 'append');
  observedAppend.mockResolvedValue(result);
  const read = vi.spyOn(test.store, 'readStream');
  const failure = { message: 'Stop unavailable' };
  await assert.rejects(test.save(test.receipt), failure);
  assert.equal(read.mock.calls.length, 0);
  assert.equal(await test.store.head(computerSubject), test.position);
}
it('refuses an unsuccessful append before reading it back', refusesAppend);

async function savesBoundOutcome(phase: PauseOutcome, fromPausing: boolean)
{
  const test = await setup();
  if (phase === ControlPhase.Paused)
  {
    const evidence = { bridgeEpoch: 'bridge-epoch', report: test.receipt };
    await assert.rejects(savePaused(test.store, 'test', test.requested, test.position, evidence));
  }
  if (fromPausing)
    await test.save(test.receipt);
  const control = await readComputerControl(test.store, 'test', 'assistant');
  if (!control || control.phase === ControlPhase.Unverified)
    throw new Error('Missing control');
  const position = await test.store.head(computerSubject);
  if (phase === ControlPhase.Paused)
  {
    const evidence = { bridgeEpoch: 'new-bridge', report: test.receipt };
    await savePaused(test.store, 'test', control, position, evidence);
  }
  else
  {
    await saveFailed(test.store, 'test', control, position);
  }
  const reason = phase === ControlPhase.Failed ? controlTimeout : controlRequested;
  const rebuilt = await readComputerControl(test.reader, 'test', 'assistant');
  const outcome = expect(rebuilt);
  outcome.toMatchObject({ phase, reason });
  const ended = await readComputerControl(test.store, 'test', 'assistant');
  if (!ended || ended.phase === ControlPhase.Unverified)
    throw new Error('Missing outcome');
  await assert.rejects(saveFailed(test.store, 'test', ended, position));
}
const finalOutcomes = [
  [ControlPhase.Paused, true],
  [ControlPhase.Failed, false],
  [ControlPhase.Failed, true],
] as const;
it.each(finalOutcomes)(
  'saves and rebuilds bound %s without outside calls, after pausing: %s', savesBoundOutcome);

async function refusesQuietReceipt(changes: Record<string, z.core.util.JSONType>)
{
  const test = await setup();
  await test.save(test.receipt);
  const control = await readComputerControl(test.store, 'test', 'assistant');
  if (!control || control.phase === ControlPhase.Unverified)
    throw new Error('Missing control');
  const position = await test.store.head(computerSubject);
  const receipt = { ...test.receipt, ...changes };
  const evidence = { bridgeEpoch: 'bridge-epoch', report: receipt };
  await assert.rejects(savePaused(test.store, 'test', control, position, evidence));
  assert.equal(await test.store.head(computerSubject), position);
}
it.each([{ epoch: 'other' }, { podUid: 'other' }, { generation: 2 }, { takeoverId: 'other' },
  { affectedTurnIds: ['second', 'first'] }, { extra: true }, { ['__proto__']: 'unexpected' },
  { executionInventory: ['process'] },
  { desktopInventory: proofUnavailable }, { desktopInventory: ['browser'] },
  { quietProof: proofUnavailable }])('refuses incomplete or misbound quiet proof %j',
  refusesQuietReceipt);

async function refusesMismatchedFold(phase: PauseOutcome)
{
  const test = await setup();
  await test.save(test.receipt);
  const binding = { assistantId: 'assistant', computerId: 'computer', generation: 1,
    podUid: 'pod', takeoverId: 'other', affectedTurnIds: ['first', 'second'] };
  let data: z.core.util.JSONType = { ...binding, reason: controlTimeout };
  if (phase === ControlPhase.Paused)
  {
    data = { ...binding, bridgeEpoch: 'bridge-epoch', supervisorEpoch: 'supervisor-epoch',
      quietProof: proofComplete };
  }
  const event = phase === ControlPhase.Paused ? TakeoverRecord.Paused : TakeoverRecord.Failed;
  await test.seed([envelope('test', computerSubject, event, data)]);
  const rebuilt = await readComputerControl(test.store, 'test', 'assistant');
  const outcome = expect(rebuilt);
  outcome.toMatchObject({ phase: ControlPhase.Unverified });
}
it.each([ControlPhase.Paused, ControlPhase.Failed] as const)('keeps a mismatched %s fold unverified',
  refusesMismatchedFold);

async function failsOversizedRequest()
{
  const turns: string[] = [];
  for (let index = 0; index < 65; index++)
    turns.push(`turn-${index}`);
  const test = await setup(turns);
  await saveFailed(test.store, 'test', test.requested, test.position);
  const rebuilt = await readComputerControl(test.store, 'test', 'assistant');
  const outcome = expect(rebuilt);
  outcome.toMatchObject({ phase: ControlPhase.Failed, affectedTurnIds: turns });
}
it('can fail a saved request that exceeds the signed gate cap', failsOversizedRequest);

/** Pin the command identities and fields independently of the event names used by the writer. */
async function recordedPauseEvents(success: boolean)
{
  const test = await setup();
  await test.save(test.receipt);
  const control = await readComputerControl(test.store, 'test', 'assistant');
  if (control?.phase !== ControlPhase.Pausing)
    throw new Error('Missing pause in progress');
  const position = await test.store.head(computerSubject);
  if (success)
  {
    const proof = { bridgeEpoch: 'new-bridge', report: test.receipt };
    await savePaused(test.store, 'test', control, position, proof);
  }
  else
    await saveFailed(test.store, 'test', control, position);

  const records = test.store.readStream(computerSubject, test.position + 1);
  const saved: StoredEvent[] = [];
  for await (const record of records)
    saved.push(record);
  assert.equal(saved.length, 2);
  const [first, next] = saved;
  if (!first || !next)
    throw new Error('Missing saved pause events');
  const started = first.event;
  const result = next.event;
  const identity = { assistantId: 'assistant', computerId: 'computer', generation: 1,
    podUid: 'pod', takeoverId: 'takeover', affectedTurnIds: ['first', 'second'] };
  const principal = { kind: MessageField.System, id: 'opencrane-server' };
  for (const event of [started, result])
  {
    assert.equal(event.subject, computerSubject);
    assert.equal(event.silo, 'test');
    assert.equal(event.source, 'opencrane-server');
    assert.deepEqual(event.principal, principal);
    assert.equal(event.commandId, event.id);
  }
  const pausing = { ...identity, bridgeEpoch: 'bridge-epoch', supervisorEpoch: 'supervisor-epoch',
    executionProof: executorExited, quietProof: proofUnavailable };
  assert.equal(started.type, TakeoverRecord.Pausing);
  assert.equal(started.id,
    'd943b441afe7ed9d9f4f6497b92525c58ca862072899ac3fd69fe3367ef03162');
  assert.deepEqual(started.data, pausing);
  if (success)
  {
    const paused = { ...identity, bridgeEpoch: 'new-bridge', supervisorEpoch: 'supervisor-epoch',
      quietProof: proofComplete };
    assert.equal(result.type, TakeoverRecord.Paused);
    assert.equal(result.id,
      '49da1e823f16a03625a7d39c169fbcaba08a2f8c914cff0a145ad2180c188fa0');
    assert.deepEqual(result.data, paused);
  }
  else
  {
    const timedOut = { ...identity, reason: controlTimeout };
    assert.equal(result.type, TakeoverRecord.Failed);
    assert.equal(result.id,
      '68b61cd3814d4843dded1fe71ced04bdd6ece33e8b8769356510818b00a9e8d0');
    assert.deepEqual(result.data, timedOut);
  }
}

it.each([true, false])('preserves pause events and command IDs on success %s', recordedPauseEvents);
