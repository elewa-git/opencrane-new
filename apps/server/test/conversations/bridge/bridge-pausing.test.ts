import { afterEach, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/event-store/testing';
import { readComputerControl } from '@opencrane/auth/computer-summary';
import { envelope } from '@opencrane/event-store/model-event';
import { savePausing, savePaused, saveFailed } from '@opencrane/computers-control-pausing/writer';

let cleanup = async () => {};
afterEach(async function closeFixture() {
  vi.restoreAllMocks();
  await cleanup();
});

async function setup(affectedTurnIds = ['first', 'second']) {
  const test = await natsFixture();
  cleanup = test.close.bind(test);
  const binding = { generation: 1, podUid: 'pod', takeoverId: 'takeover', affectedTurnIds };
  const intent = { ...binding, computerId: 'computer', assistantId: 'assistant',
    conversationId: 'chat', requesterId: 'alice', requesterEventId: 'first',
    leaseId: 'takeover', reason: 'requester_requested' };
  await test.seed([envelope('test', 'computer-assistant', 'takeover.requested', intent)]);
  const control = await readComputerControl(test.store, 'test', 'assistant');
  if (!control || control.phase !== 'requested') throw new Error('Missing request');
  const requested = control;
  const position = await test.store.head('computer-assistant');
  const receipt = { kind: 'executor_stop', ...binding, epoch: 'supervisor-epoch',
    executionQuiet: true, executionInventory: [], desktopInventory: [], quietProof: 'complete',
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
async function refusesMissingField(field: string) {
  const test = await setup();
  const receipt: Record<string, z.core.util.JSONType> = { ...test.receipt };
  delete receipt[field];
  const append = vi.spyOn(test.store, 'append');
  await expect(test.save(receipt)).rejects.toThrow();
  expect(append).not.toHaveBeenCalled();
  expect(await test.store.head('computer-assistant')).toBe(test.position);
}
it.each(requiredFields)('requires the single supervisor field %s before appending',
  refusesMissingField);

async function refusesWrongKind() {
  const test = await setup();
  const append = vi.spyOn(test.store, 'append');
  await expect(test.save({ ...test.receipt, kind: 'bridge_quiet' })).rejects.toThrow();
  expect(append).not.toHaveBeenCalled();
  expect(await test.store.head('computer-assistant')).toBe(test.position);
}
it('refuses a receipt from a different operation before appending', refusesWrongKind);

async function checksReadBack(missing: boolean) {
  const test = await setup();
  const append = test.store.append.bind(test.store);
  async function wrongReply(...args: Parameters<typeof append>) {
    const result = await append(...args);
    if (result.status !== 'appended') return result;
    const sequence = missing ? result.sequence + 1 : test.position;
    return { ...result, sequence };
  }
  vi.spyOn(test.store, 'append').mockImplementation(wrongReply);
  await expect(test.save(test.receipt)).rejects.toThrow(/^Stop unavailable$/u);
  // Confirm the append happened, but its reply did not prove which event was saved.
  expect(await test.store.head('computer-assistant')).toBe(test.position + 1);
}
it.each([false, true])('refuses mismatched read-back with a missing event: %s', checksReadBack);

async function refusesAppend() {
  const test = await setup();
  const result = { status: 'conflict' as const };
  vi.spyOn(test.store, 'append').mockResolvedValue(result);
  const read = vi.spyOn(test.store, 'readStream');
  await expect(test.save(test.receipt)).rejects.toThrow(/^Stop unavailable$/u);
  expect(read).not.toHaveBeenCalled();
  expect(await test.store.head('computer-assistant')).toBe(test.position);
}
it('refuses an unsuccessful append before reading it back', refusesAppend);

async function savesBoundOutcome(phase: 'paused' | 'failed', fromPausing: boolean) {
  const test = await setup();
  if (phase === 'paused') {
    const evidence = { bridgeEpoch: 'bridge-epoch', report: test.receipt };
    await expect(savePaused(test.store, 'test', test.requested, test.position, evidence))
      .rejects.toThrow();
  }
  if (fromPausing) await test.save(test.receipt);
  const control = await readComputerControl(test.store, 'test', 'assistant');
  if (!control || control.phase === 'unverified') throw new Error('Missing control');
  const position = await test.store.head('computer-assistant');
  if (phase === 'paused') {
    const evidence = { bridgeEpoch: 'new-bridge', report: test.receipt };
    await savePaused(test.store, 'test', control, position, evidence);
  } else {
    await saveFailed(test.store, 'test', control, position);
  }
  const reason = phase === 'failed' ? 'pause_timeout' : 'requester_requested';
  expect(await readComputerControl(test.reader, 'test', 'assistant')).toMatchObject({ phase, reason });
  const ended = await readComputerControl(test.store, 'test', 'assistant');
  if (!ended || ended.phase === 'unverified') throw new Error('Missing outcome');
  await expect(saveFailed(test.store, 'test', ended, position)).rejects.toThrow();
}
it.each([['paused', true], ['failed', false], ['failed', true]] as const)(
  'saves and rebuilds bound %s without outside calls, after pausing: %s', savesBoundOutcome);

async function refusesQuietReceipt(changes: Record<string, z.core.util.JSONType>) {
  const test = await setup();
  await test.save(test.receipt);
  const control = await readComputerControl(test.store, 'test', 'assistant');
  if (!control || control.phase === 'unverified') throw new Error('Missing control');
  const position = await test.store.head('computer-assistant');
  const receipt = { ...test.receipt, ...changes };
  const evidence = { bridgeEpoch: 'bridge-epoch', report: receipt };
  await expect(savePaused(test.store, 'test', control, position, evidence))
    .rejects.toThrow();
  expect(await test.store.head('computer-assistant')).toBe(position);
}
it.each([{ epoch: 'other' }, { podUid: 'other' }, { generation: 2 }, { takeoverId: 'other' },
  { affectedTurnIds: ['second', 'first'] }, { extra: true }, { ['__proto__']: 'unexpected' },
  { executionInventory: ['process'] },
  { desktopInventory: 'unavailable' }, { desktopInventory: ['browser'] },
  { quietProof: 'unavailable' }])('refuses incomplete or misbound quiet proof %j',
  refusesQuietReceipt);

async function refusesMismatchedFold(phase: 'paused' | 'failed') {
  const test = await setup();
  await test.save(test.receipt);
  const binding = { assistantId: 'assistant', computerId: 'computer', generation: 1,
    podUid: 'pod', takeoverId: 'other', affectedTurnIds: ['first', 'second'] };
  let data: z.core.util.JSONType = { ...binding, reason: 'pause_timeout' };
  if (phase === 'paused') {
    data = { ...binding, bridgeEpoch: 'bridge-epoch', supervisorEpoch: 'supervisor-epoch',
      quietProof: 'complete' };
  }
  await test.seed([envelope('test', 'computer-assistant', `takeover.${phase}`, data)]);
  expect(await readComputerControl(test.store, 'test', 'assistant'))
    .toMatchObject({ phase: 'unverified' });
}
it.each(['paused', 'failed'] as const)('keeps a mismatched %s fold unverified',
  refusesMismatchedFold);

async function failsOversizedRequest() {
  const turns: string[] = [];
  for (let index = 0; index < 65; index++) turns.push(`turn-${index}`);
  const test = await setup(turns);
  await saveFailed(test.store, 'test', test.requested, test.position);
  expect(await readComputerControl(test.store, 'test', 'assistant'))
    .toMatchObject({ phase: 'failed', affectedTurnIds: turns });
}
it('can fail a saved request that exceeds the signed gate cap', failsOversizedRequest);

/** Pin the command identities and fields independently of the event names used by the writer. */
async function recordedPauseEvents(success: boolean)
{
  const test = await setup();
  await test.save(test.receipt);
  const control = await readComputerControl(test.store, 'test', 'assistant');
  if (control?.phase !== 'pausing')
    throw new Error('Missing pause in progress');
  const position = await test.store.head('computer-assistant');
  if (success)
  {
    const proof = { bridgeEpoch: 'new-bridge', report: test.receipt };
    await savePaused(test.store, 'test', control, position, proof);
  }
  else
    await saveFailed(test.store, 'test', control, position);

  const records = test.store.readStream('computer-assistant', test.position + 1);
  const saved: StoredEvent[] = [];
  for await (const record of records)
    saved.push(record);
  expect(saved).toHaveLength(2);
  const [first, next] = saved;
  if (!first || !next)
    throw new Error('Missing saved pause events');
  const started = first.event;
  const result = next.event;
  const identity = { assistantId: 'assistant', computerId: 'computer', generation: 1,
    podUid: 'pod', takeoverId: 'takeover', affectedTurnIds: ['first', 'second'] };
  const principal = { kind: 'system', id: 'opencrane-server' };
  for (const event of [started, result])
  {
    expect(event.subject).toBe('computer-assistant');
    expect(event.silo).toBe('test');
    expect(event.source).toBe('opencrane-server');
    expect(event.principal).toEqual(principal);
    expect(event.commandId).toBe(event.id);
  }
  const pausing = { ...identity, bridgeEpoch: 'bridge-epoch', supervisorEpoch: 'supervisor-epoch',
    executionProof: 'exited', quietProof: 'unavailable' };
  expect(started.type).toBe('takeover.pausing');
  expect(started.id).toBe('d943b441afe7ed9d9f4f6497b92525c58ca862072899ac3fd69fe3367ef03162');
  expect(started.data).toEqual(pausing);
  if (success)
  {
    const paused = { ...identity, bridgeEpoch: 'new-bridge', supervisorEpoch: 'supervisor-epoch',
      quietProof: 'complete' };
    expect(result.type).toBe('takeover.paused');
    expect(result.id).toBe('49da1e823f16a03625a7d39c169fbcaba08a2f8c914cff0a145ad2180c188fa0');
    expect(result.data).toEqual(paused);
  }
  else
  {
    const timedOut = { ...identity, reason: 'pause_timeout' };
    expect(result.type).toBe('takeover.failed');
    expect(result.id).toBe('68b61cd3814d4843dded1fe71ced04bdd6ece33e8b8769356510818b00a9e8d0');
    expect(result.data).toEqual(timedOut);
  }
}

it.each([true, false])('preserves pause events and command IDs on success %s', recordedPauseEvents);
