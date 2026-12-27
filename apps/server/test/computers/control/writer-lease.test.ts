import { afterEach, expect, it, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { natsFixture, event } from '@opencrane/event-store/testing';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { readComputerControl } from '@opencrane/auth/computer-summary';
import type { End } from '@opencrane/computers-control-leases/types';
import { endWriter, grantWriter, renewWriter, returnWriter } from '@opencrane/computers-control-leases';
import { WriterSlot, writerProxyInstanceId } from '@opencrane/computers-control-leases/session';
import { viewerStream, writerStream } from '@opencrane/computers-rfb/streams';

/** Keep independent examples of the fields the writer puts on the wire. */
const leaseExamples = {
  Request: 'requester_requested',
  Returned: 'returned',
  Disconnected: 'disconnect',
  Expired: 'expired',
  Revoked: 'revoked',
  ProxyFailed: 'proxy_failure',
  Ended: 'ended',
  Unconfirmed: 'closure_unknown',
  Human: 'human',
  System: 'system',
} as const;

const appendExamples = { Saved: 'appended', Unavailable: 'unavailable' } as const;

let fixture: Awaited<ReturnType<typeof natsFixture>>;
afterEach(async function closeFixture()
{
  vi.restoreAllMocks();
  await fixture?.close();
});
async function accessAllowed()
{}

const binding = { assistantId: 'assistant', computerId: 'desktop', generation: 1,
  podUid: 'pod', conversationId: 'chat', requesterId: 'alice',
  requesterEventId: 'request', takeoverId: 'takeover', leaseId: 'lease',
  affectedTurnIds: [] };

async function setup(quiet = true)
{
  fixture = await natsFixture();
  const ready = { ...event('ready', 'computer-assistant', 'computer.ready'),
    data: { assistantId: 'assistant', computerId: 'desktop', generation: 1, podUid: 'pod' } };
  const requested = { ...event('requested', 'computer-assistant', 'takeover.requested'),
    commandId: 'request-command', data: { ...binding, reason: leaseExamples.Request } };
  const proofBinding = { assistantId: binding.assistantId, computerId: binding.computerId,
    generation: binding.generation, podUid: binding.podUid,
    takeoverId: binding.takeoverId, affectedTurnIds: binding.affectedTurnIds };
  const pausing = { ...event('pausing', 'computer-assistant', 'takeover.pausing'),
    data: { ...proofBinding, bridgeEpoch: 'bridge', supervisorEpoch: 'supervisor',
      executionProof: 'exited', quietProof: 'unavailable' } };
  const paused = { ...event('paused', 'computer-assistant', 'takeover.paused'),
    data: { ...proofBinding, bridgeEpoch: 'bridge', supervisorEpoch: 'supervisor',
      quietProof: 'complete' } };
  if (quiet) {
    await fixture.seed([ready, requested, pausing, paused]);
  } else {
    await fixture.seed([ready, requested]);
  }
  const { affectedTurnIds: _turns, ...owner } = binding;
  const input = { ...owner, commandId: 'start-command', writerSessionId: 'socket',
    proxyInstanceId: writerProxyInstanceId, expiresAt: new Date(Date.now() + 60_000).toISOString(),
    originalExpiresAt: new Date(Date.now() + 120_000).toISOString() };
  return { store: fixture.store, input };
}
function returnInput(input: Awaited<ReturnType<typeof setup>>['input'])
{
  return { assistantId: input.assistantId, computerId: input.computerId,
    generation: input.generation, podUid: input.podUid,
    conversationId: input.conversationId, requesterId: input.requesterId,
    requesterEventId: input.requesterEventId, takeoverId: input.takeoverId,
    leaseId: input.leaseId, writerSessionId: input.writerSessionId,
    commandId: 'return-command' };
}

async function grantsOnlyAfterQuietProof()
{
  const { store, input } = await setup();
  const started = await grantWriter(store, 'test', input, accessAllowed);
  const startPhase = expect(started.phase);
  startPhase.toBe('started');
  const savedPhase = expect((await readComputerControl(store, 'test', 'assistant'))?.phase);
  savedPhase.toBe('started');
  const secondGrant = expect(grantWriter(store, 'test', { ...input, commandId: 'second' }, accessAllowed))
    .rejects;
  await secondGrant.toThrow();
}
it('saves one exclusive writer lease after quiet proof', grantsOnlyAfterQuietProof);

async function refusesChangedStartRetries()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const changedExpiry = { ...input,
    expiresAt: new Date(Date.parse(input.expiresAt) - 1000).toISOString() };
  const changedOriginal = { ...input,
    originalExpiresAt: new Date(Date.parse(input.originalExpiresAt) - 1000).toISOString() };
  const changedExpiryGrant = expect(grantWriter(store, 'test', changedExpiry, accessAllowed))
    .rejects;
  await changedExpiryGrant.toThrow('Control conflict');
  const changedLimitGrant = expect(grantWriter(store, 'test', changedOriginal, accessAllowed))
    .rejects;
  await changedLimitGrant.toThrow('Control conflict');
}
it('refuses a start command id reused with changed expiry fields', refusesChangedStartRetries);

async function refusesBeforeQuietProof()
{
  const { store, input } = await setup(false);
  const unconfirmedGrant = expect(grantWriter(store, 'test', input, accessAllowed)).rejects;
  await unconfirmedGrant.toThrow();
  const savedPhase = expect((await readComputerControl(store, 'test', 'assistant'))?.phase);
  savedPhase.toBe('requested');
}
it('refuses a writer before quiet proof is saved', refusesBeforeQuietProof);

async function returnsOnceAndCannotRenew()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const command = returnInput(input);
  const returned = await returnWriter(store, 'test', command, accessAllowed);
  const returnPhase = expect(returned.phase);
  returnPhase.toBe('returning');
  const repeatedReturn = expect(await returnWriter(store, 'test', command, accessAllowed));
  repeatedReturn.toEqual(returned);
  const lateRenewal = expect(renewWriter(store, 'test', { ...input, commandId: 'renew-command',
    writerSessionId: input.writerSessionId,
    proxyInstanceId: input.proxyInstanceId, originalExpiresAt: input.originalExpiresAt,
    expiresAt: new Date(Date.now() + 60_000).toISOString() }, accessAllowed)).rejects;
  await lateRenewal.toThrow();
}
it('saves Return once and refuses renewal afterwards', returnsOnceAndCannotRenew);

async function refusesInputOutsideTheSingleSlot()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const forwarded: Buffer[] = [];
  const recordingSocket = new PassThrough();
  function record(bytes: Buffer)
  {
    forwarded.push(bytes);
  }
  function send(bytes: Buffer)
  {
    recordingSocket.write(bytes);
  }
  recordingSocket.on('data', record);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  const second = new WriterSlot(store, 'test', input, accessAllowed);
  const competingClaim = expect(await second.claim());
  competingClaim.toBe(false);
  const accepted = writerStream(slot, 'lease', 'socket', send);
  accepted(Buffer.from('RFB 003.008\n'));
  accepted(Buffer.from([1]));
  accepted(Buffer.from([1]));
  accepted(Buffer.from([4, 1, 0, 0, 0, 0, 0, 65]));
  const acceptedMessages = expect(forwarded);
  acceptedMessages.toHaveLength(4);
  recordingSocket.destroy();
  accepted(Buffer.from([6, 0, 0, 0]));
  const afterClipboard = expect(forwarded);
  afterClipboard.toHaveLength(4);
  slot.close();
  accepted(Buffer.from([4, 1, 0, 0, 0, 0, 0, 65]));
  const afterClosure = expect(forwarded);
  afterClosure.toHaveLength(4);
}
it('refuses clipboard and input after the writer slot closes', refusesInputOutsideTheSingleSlot);

function viewersCannotSendInput()
{
  for (const input of [
    Buffer.from([4, 1, 0, 0, 0, 0, 0, 65]),
    Buffer.from([5, 1, 0, 1, 0, 1]),
    Buffer.from([6, 0, 0, 0]),
    Buffer.from([7, 0, 0, 0]),
  ]) {
    const forwarded: Buffer[] = [];
    let refused = false;
    function record(bytes: Buffer)
    {
      forwarded.push(bytes);
    }
    function refuse()
    {
      refused = true;
    }
    const accept = viewerStream(record, refuse);
    accept(Buffer.from('RFB 003.008\n'));
    accept(Buffer.from([1]));
    accept(Buffer.from([1]));
    accept(input);
    const inputRefusal = expect(refused);
    inputRefusal.toBe(true);
    const acceptedMessages = expect(forwarded);
    acceptedMessages.toHaveLength(3);
  }
}
it('keeps viewer input, clipboard and file extensions read-only', viewersCannotSendInput);

async function rejectsStaleWriter()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const wrongOwner = new WriterSlot(store, 'test', { ...input, requesterId: 'bob' }, accessAllowed);
  const foreignClaim = expect(await wrongOwner.claim());
  foreignClaim.toBe(false);
  const oldGeneration = new WriterSlot(store, 'test', { ...input, generation: 2 }, accessAllowed);
  const staleClaim = expect(await oldGeneration.claim());
  staleClaim.toBe(false);
  const oldProxy = new WriterSlot(store, 'test', { ...input, proxyInstanceId: 'old' },
    accessAllowed);
  const oldProxyClaim = expect(await oldProxy.claim());
  oldProxyClaim.toBe(false);
  function noAccess(): Promise<void>
  {
    return Promise.reject(new Error('Unavailable'));
  }
  const unavailable = new WriterSlot(store, 'test', input, noAccess);
  const deniedClaim = expect(await unavailable.claim());
  deniedClaim.toBe(false);
  await returnWriter(store, 'test', returnInput(input), accessAllowed);
  const afterReturn = new WriterSlot(store, 'test', input, accessAllowed);
  const returnedClaim = expect(await afterReturn.claim());
  returnedClaim.toBe(false);
}
it('refuses a different requester, old generation, outage and returned lease', rejectsStaleWriter);

async function renewsOnlyTheLiveSlot()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  const renewed = await renewWriter(store, 'test', { ...input,
    commandId: 'renew-command', expiresAt: new Date(Date.now() + 90_000).toISOString(),
  }, accessAllowed);
  const renewalPhase = expect(renewed.phase);
  renewalPhase.toBe('renewed');
  const lateRenewal = expect(renewWriter(store, 'test', { ...input, commandId: 'too-late',
    expiresAt: new Date(Date.now() + 121_000).toISOString(),
  }, accessAllowed)).rejects;
  await lateRenewal.toThrow();
  slot.close();
  const closedRenewal = expect(renewWriter(store, 'test', { ...input, commandId: 'disconnected',
    expiresAt: new Date(Date.now() + 100_000).toISOString(),
  }, accessAllowed)).rejects;
  await closedRenewal.toThrow();
  const reopened = new WriterSlot(store, 'test', input, accessAllowed);
  const repeatedClaim = expect(await reopened.claim());
  repeatedClaim.toBe(false);
}
it('renews only a live slot within the original deadline', renewsOnlyTheLiveSlot);

async function refusesChangedRenewalRetries()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  try {
    const renewal = { ...input, commandId: 'renew-command',
      expiresAt: new Date(Date.now() + 90_000).toISOString() };
    await renewWriter(store, 'test', renewal, accessAllowed);
    const changedExpiry = { ...renewal,
      expiresAt: new Date(Date.parse(renewal.expiresAt) - 1000).toISOString() };
    const changedOriginal = { ...renewal,
      originalExpiresAt: new Date(Date.parse(renewal.originalExpiresAt) - 1000).toISOString() };
    const changedExpiryRenewal = expect(renewWriter(store, 'test', changedExpiry, accessAllowed))
      .rejects;
    await changedExpiryRenewal.toThrow('Control conflict');
    const changedLimitRenewal = expect(renewWriter(store, 'test', changedOriginal, accessAllowed))
      .rejects;
    await changedLimitRenewal.toThrow('Control conflict');
  } finally {
    slot.close();
  }
}
it('refuses a renewal command id reused with changed expiry fields',
  refusesChangedRenewalRetries);

async function refusesAccessRemovedDuringComputerRead()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  let releaseRead: (() => void) | undefined;
  let signalRead: (() => void) | undefined;
  const readHeld = new Promise<void>(function captureSignal(resolve)
  {
    signalRead = resolve;
  });
  const readReleased = new Promise<void>(function captureRelease(resolve)
  {
    releaseRead = resolve;
  });
  const originalRead = store.readStream.bind(store);
  let readCount = 0;
  async function* delayedRead(rows: AsyncIterable<StoredEvent>)
  {
    signalRead?.();
    await readReleased;
    for await (const row of rows) yield row;
  }
  function readStream(subject: string, sequence?: number, deadline?: number,
    includeConversationCloses?: boolean)
  {
    readCount += 1;
    const rows = originalRead(subject, sequence, deadline, includeConversationCloses);
    if (readCount === 2)
      return delayedRead(rows);
    return rows;
  }
  const reads = vi.spyOn(store, 'readStream');
  reads.mockImplementation(readStream);
  let removed = false;
  let accessChecks = 0;
  function checkAccess(): Promise<void>
  {
    accessChecks += 1;
    if (removed)
      return Promise.reject(new Error('Member removed'));
    return Promise.resolve();
  }
  const slot = new WriterSlot(store, 'test', input, checkAccess);
  try {
    const claim = slot.claim();
    await readHeld;
    removed = true;
    const removedAt = performance.now();
    releaseRead?.();
    const revokedClaim = expect(await claim);
    revokedClaim.toBe(false);
    const refusalDelay = expect(performance.now() - removedAt);
    refusalDelay.toBeLessThan(2_000);
    const checksDuringRead = expect(accessChecks);
    checksDuringRead.toBeGreaterThanOrEqual(2);
    const permissionAfterRemoval = expect(slot.allows(input.leaseId, input.writerSessionId));
    permissionAfterRemoval.toBe(false);
  } finally {
    releaseRead?.();
    slot.close();
  }
}
it('refuses input when access is removed during a delayed computer read',
  refusesAccessRemovedDuringComputerRead);

async function keepsLeaseExpiryAfterClockMovesBack()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const wallStart = Date.now();
  let wallNow = wallStart;
  function clockTime()
  {
    return wallNow;
  }
  const wallClock = vi.spyOn(Date, 'now');
  wallClock.mockImplementation(clockTime);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  try {
    const initialClaim = expect(await slot.claim());
    initialClaim.toBe(true);
    const savedDeadline = slot['leaseUntil'];
    let monotonicNow = performance.now();
    function monotonicTime()
    {
      return monotonicNow;
    }
    const steadyClock = vi.spyOn(performance, 'now');
    steadyClock.mockImplementation(monotonicTime);
    wallNow -= 60_000;
    await slot['refresh']();
    const refreshedDeadline = expect(slot['leaseUntil']);
    refreshedDeadline.toBe(savedDeadline);
    const beforeDeadline = expect(slot.allows(input.leaseId, input.writerSessionId));
    beforeDeadline.toBe(true);
    monotonicNow = savedDeadline + 1;
    const afterDeadline = expect(slot.allows(input.leaseId, input.writerSessionId));
    afterDeadline.toBe(false);
  } finally {
    slot.close();
  }
}
it('does not extend a saved lease after the wall clock moves backwards',
  keepsLeaseExpiryAfterClockMovesBack);

async function refusesAnExpiredSlotBeforeApplyingANewExpiry()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  let monotonicNow = 1000;
  function monotonicTime()
  {
    return monotonicNow;
  }
  const steadyClock = vi.spyOn(performance, 'now');
  steadyClock.mockImplementation(monotonicTime);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  try {
    const initialClaim = expect(await slot.claim());
    initialClaim.toBe(true);
    monotonicNow += 61_000;
    const laterExpiry = new Date(Date.now() + 90_000).toISOString();
    function applyLaterExpiry()
    {
      slot['updateDeadlines'](laterExpiry, input.originalExpiresAt);
    }
    const renewalAttempt = expect(applyLaterExpiry);
    renewalAttempt.toThrow('Control unavailable');
    const afterDeadline = expect(slot.allows(input.leaseId, input.writerSessionId));
    afterDeadline.toBe(false);
  } finally {
    slot.close();
  }
}
it('does not revive an expired slot when a later saved expiry arrives',
  refusesAnExpiredSlotBeforeApplyingANewExpiry);

async function cancelsQueuedInputAtLeaseExpiry()
{
  const { store, input } = await setup();
  input.expiresAt = new Date(Date.now() + 1_200).toISOString();
  await grantWriter(store, 'test', input, accessAllowed);
  let signalRefresh: (() => void) | undefined;
  let releaseRefresh: (() => void) | undefined;
  const refreshHeld = new Promise<void>(function captureRefresh(resolve)
  {
    signalRefresh = resolve;
  });
  const refreshReleased = new Promise<void>(function captureRelease(resolve)
  {
    releaseRefresh = resolve;
  });
  let accessChecks = 0;
  async function checkAccess()
  {
    accessChecks += 1;
    if (accessChecks === 3) {
      signalRefresh?.();
      await refreshReleased;
    }
  }
  const slot = new WriterSlot(store, 'test', input, checkAccess);
  const forwarded: string[] = [];
  let releaseDelivery: (() => void) | undefined;
  let deliverySignal: AbortSignal | undefined;
  function queueDelivery(bytes: Buffer, signal: AbortSignal)
  {
    deliverySignal = signal;
    return new Promise<void>(function holdDelivery(resolve)
    {
      releaseDelivery = function deliver()
      {
        if (!signal.aborted)
          forwarded.push(bytes.toString('hex'));
        resolve();
      };
    });
  }
  try {
    const initialClaim = expect(await slot.claim());
    initialClaim.toBe(true);
    const refresh = slot['refresh']();
    await refreshHeld;
    const untilQueue = slot['leaseUntil'] - performance.now() - 100;
    await wait(Math.max(0, untilQueue));
    const queuedInput = expect(slot.send(Buffer.from([4, 1, 0, 0, 0, 0, 0, 65]), queueDelivery));
    queuedInput.toBe(true);
    await wait(Math.max(0, slot['leaseUntil'] - performance.now() + 100));
    const cancellation = expect(deliverySignal?.aborted);
    cancellation.toBe(true);
    releaseDelivery?.();
    await slot.drain();
    const deliveredMessages = expect(forwarded);
    deliveredMessages.toEqual([]);
    releaseRefresh?.();
    await refresh;
  } finally {
    releaseDelivery?.();
    releaseRefresh?.();
    slot.close();
  }
}
it('aborts a key queued just before lease expiry before it can be forwarded',
  cancelsQueuedInputAtLeaseExpiry);

async function cancelsQueuedInputWhileRefreshIsStalled()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  let signalRefresh: (() => void) | undefined;
  let releaseRefresh: (() => void) | undefined;
  const refreshHeld = new Promise<void>(function captureRefresh(resolve)
  {
    signalRefresh = resolve;
  });
  const refreshReleased = new Promise<void>(function captureRelease(resolve)
  {
    releaseRefresh = resolve;
  });
  let accessChecks = 0;
  async function checkAccess()
  {
    accessChecks += 1;
    if (accessChecks === 3) {
      signalRefresh?.();
      await refreshReleased;
      throw new Error('Member removed');
    }
  }
  const slot = new WriterSlot(store, 'test', input, checkAccess);
  const forwarded: string[] = [];
  let releaseDelivery: (() => void) | undefined;
  let deliverySignal: AbortSignal | undefined;
  function queueDelivery(bytes: Buffer, signal: AbortSignal)
  {
    deliverySignal = signal;
    return new Promise<void>(function holdDelivery(resolve)
    {
      releaseDelivery = function deliver()
      {
        if (!signal.aborted)
          forwarded.push(bytes.toString('hex'));
        resolve();
      };
    });
  }
  try {
    const initialClaim = expect(await slot.claim());
    initialClaim.toBe(true);
    const queuedInput = expect(slot.send(Buffer.from([4, 1, 0, 0, 0, 0, 0, 65]), queueDelivery));
    queuedInput.toBe(true);
    const refresh = slot['refresh']();
    await refreshHeld;
    await wait(Math.max(0, slot['permissionUntil'] - performance.now() + 100));
    const cancellation = expect(deliverySignal?.aborted);
    cancellation.toBe(true);
    releaseDelivery?.();
    await slot.drain();
    const deliveredMessages = expect(forwarded);
    deliveredMessages.toEqual([]);
    releaseRefresh?.();
    await refresh;
  } finally {
    releaseDelivery?.();
    releaseRefresh?.();
    slot.close();
  }
}
it('aborts queued input while a revocation check is stalled',
  cancelsQueuedInputWhileRefreshIsStalled);

async function closesInputWhenReturnCannotBeSaved()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  const writes = vi.spyOn(store, 'append');
  writes.mockResolvedValue({ status: appendExamples.Unavailable, cause: 'fixture' });
  const failedReturn = expect(returnWriter(store, 'test', returnInput(input), accessAllowed))
    .rejects;
  await failedReturn.toThrow('Control unavailable');
  const permissionAfterFailure = expect(slot.allows(input.leaseId, input.writerSessionId));
  permissionAfterFailure.toBe(false);
  const reopened = new WriterSlot(store, 'test', input, accessAllowed);
  const repeatedClaim = expect(await reopened.claim());
  repeatedClaim.toBe(false);
}
it('closes input on a Return append outage and refuses another socket',
  closesInputWhenReturnCannotBeSaved);

async function closesAfterDrainingTheLastInput()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  const sent: string[] = [];
  let cancelled = 0;
  const pending: Array<() => void> = [];
  function queueInput(bytes: Buffer, signal: AbortSignal)
  {
    return new Promise<void>(function waitForDelivery(resolve)
    {
      signal.addEventListener('abort', function cancel()
      {
        cancelled += 1;
        resolve();
      },
        { once: true });
      pending.push(function deliver()
      {
        if (!signal.aborted)
          sent.push(bytes.toString('hex'));
        resolve();
      });
    });
  }
  const key = Buffer.from([4, 1, 0, 0, 0, 0, 0, 65]);
  function immediateInput(bytes: Buffer)
  {
    sent.push(bytes.toString('hex'));
  }
  slot.send(key, immediateInput);
  slot.send(key, queueInput);
  await returnWriter(store, 'test', returnInput(input), accessAllowed);
  let drained = false;
  async function drain()
  {
    const permissionAfterReturn = expect(slot.allows(input.leaseId, input.writerSessionId));
    permissionAfterReturn.toBe(false);
    await slot.drain();
    drained = true;
    return 'pod-drain';
  }
  const ending = endWriter(store, 'test', { ...returnInput(input),
    commandId: 'end-command', reason: leaseExamples.Returned }, drain, accessAllowed);
  await Promise.resolve();
  const beforeClosure = expect(sent);
  beforeClosure.toHaveLength(1);
  const lateInput = expect(slot.send(key, queueInput));
  lateInput.toBe(false);
  pending[0]?.();
  const ended = await ending;
  const completedDrain = expect(drained);
  completedDrain.toBe(true);
  const afterDrain = expect(sent);
  afterDrain.toHaveLength(1);
  const cancelledInputs = expect(cancelled);
  cancelledInputs.toBe(1);
  const closurePhase = expect(ended.phase);
  closurePhase.toBe('ended');
  const savedProof = expect(ended.closureReceiptId);
  savedProof.toBe('pod-drain');
  const workAllowed = expect(ended.canStartNewWork);
  workAllowed.toBe(true);
  await readComputerControl(store, 'test', input.assistantId);
  await readComputerControl(store, 'test', input.assistantId);
  const afterClosure = expect(sent);
  afterClosure.toHaveLength(1);
}
it('closes input before draining and accounts for the last accepted key',
  closesAfterDrainingTheLastInput);

async function keepsUnknownClosurePaused()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  function unavailableDrain()
  {
    return Promise.resolve(undefined);
  }
  const unknown = await endWriter(store, 'test', { ...returnInput(input),
    commandId: 'unknown-command', reason: leaseExamples.Disconnected }, unavailableDrain, accessAllowed);
  const closurePhase = expect(unknown.phase);
  closurePhase.toBe('closure_unknown');
  const workAllowed = expect(unknown.canStartNewWork);
  workAllowed.toBeUndefined();
  const oldPermission = expect(slot.allows(input.leaseId, input.writerSessionId));
  oldPermission.toBe(false);
  const second = new WriterSlot(store, 'test', input, accessAllowed);
  const secondClaim = expect(await second.claim());
  secondClaim.toBe(false);
  const savedPhase = expect((await readComputerControl(store, 'test', 'assistant'))?.phase);
  savedPhase.toBe('closure_unknown');
}
it('marks an unproved disconnect unknown and leaves agent work paused',
  keepsUnknownClosurePaused);

async function resolvesEndAfterLostReadback(proved: boolean)
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  if (proved) {
    const slot = new WriterSlot(store, 'test', input, accessAllowed);
    const initialClaim = expect(await slot.claim());
    initialClaim.toBe(true);
  }
  const command: End = { ...returnInput(input), commandId: 'end-after-lost-reply',
    reason: proved ? leaseExamples.Expired : leaseExamples.Disconnected };
  const expectedPhase = proved ? leaseExamples.Ended : leaseExamples.Unconfirmed;
  let proofCalls = 0;
  function proveDrain()
  {
    proofCalls += 1;
    return Promise.resolve('pod-drain');
  }
  const originalAppend = store.append.bind(store);
  const originalRead = store.readStream.bind(store);
  let loseReadback = false;
  let appendCalls = 0;
  async function append(commandToSave: Parameters<typeof store.append>[0])
  {
    appendCalls += 1;
    const result = await originalAppend(commandToSave);
    if (result.status === appendExamples.Saved)
      loseReadback = true;
    return result;
  }
  async function* readStream(subject: string, sequence?: number, deadline?: number,
    includeConversationCloses?: boolean)
  {
    if (loseReadback) {
      loseReadback = false;
      throw new Error('Readback lost');
    }
    const rows = originalRead(subject, sequence, deadline, includeConversationCloses);
    for await (const row of rows) yield row;
  }
  const writes = vi.spyOn(store, 'append');
  writes.mockImplementation(append);
  const reads = vi.spyOn(store, 'readStream');
  reads.mockImplementation(readStream);
  const lostReadback = expect(endWriter(store, 'test', command, proveDrain, accessAllowed))
    .rejects;
  await lostReadback.toThrow('Readback lost');
  const saved = await readComputerControl(store, 'test', input.assistantId);
  const savedPhase = expect(saved?.phase);
  savedPhase.toBe(expectedPhase);
  const resolved = await endWriter(store, 'test', command, proveDrain, accessAllowed);
  const recoveredEnd = expect(resolved);
  recoveredEnd.toEqual(saved);
  const initialWrites = expect(appendCalls);
  initialWrites.toBe(1);
  const deliveryChecks = expect(proofCalls);
  deliveryChecks.toBe(proved ? 1 : 0);
  const changedReason = expect(endWriter(store, 'test', { ...command, reason: leaseExamples.Revoked },
    proveDrain, accessAllowed)).rejects;
  await changedReason.toThrow('Control conflict');
  const writesAfterRetry = expect(appendCalls);
  writesAfterRetry.toBe(1);
}
it.each([true, false])('resolves a %s proof end after its saved reply is lost',
  resolvesEndAfterLostReadback);

async function closesOnFailedEndAppend()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  function drain()
  {
    return Promise.resolve('pod-drain');
  }
  const writes = vi.spyOn(store, 'append');
  writes.mockResolvedValue({ status: appendExamples.Unavailable, cause: 'fixture' });
  const failedEnd = expect(endWriter(store, 'test', { ...returnInput(input),
    commandId: 'end-command', reason: leaseExamples.Expired }, drain, accessAllowed))
    .rejects;
  await failedEnd.toThrow('Control unavailable');
  const permissionAfterFailure = expect(slot.allows(input.leaseId, input.writerSessionId));
  permissionAfterFailure.toBe(false);
}
it('keeps input shut if saving expiry fails', closesOnFailedEndAppend);

async function completesSavedReturnOnlyWithProof()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  await returnWriter(store, 'test', returnInput(input), accessAllowed);
  function drain()
  {
    return Promise.resolve('pod-drain');
  }
  const ended = await endWriter(store, 'test', { ...returnInput(input),
    commandId: 'end-command', reason: leaseExamples.Returned }, drain, accessAllowed);
  const closurePhase = expect(ended.phase);
  closurePhase.toBe('ended');
  const savedReason = expect(ended.reason);
  savedReason.toBe('returned');
  const workAllowed = expect(ended.canStartNewWork);
  workAllowed.toBe(true);
  const oldSocket = new WriterSlot(store, 'test', input, accessAllowed);
  const oldClaim = expect(await oldSocket.claim());
  oldClaim.toBe(false);
}
it('completes Return after the saved request and a Pod drain receipt',
  completesSavedReturnOnlyWithProof);

async function foreignReturnCannotCloseCurrentInput()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  const foreignReturn = expect(returnWriter(store, 'test', { ...returnInput(input), requesterId: 'bob' },
    accessAllowed)).rejects;
  await foreignReturn.toThrow('Control conflict');
  const currentPermission = expect(slot.allows(input.leaseId, input.writerSessionId));
  currentPermission.toBe(true);
  slot.close();
}
it('does not let a different requester close the current writer',
  foreignReturnCannotCloseCurrentInput);

async function rejectsOldEndRecordsAsProof()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  await fixture.seed([{ ...event('historical-end', 'computer-assistant', 'takeover.ended'),
    data: { assistantId: input.assistantId, computerId: input.computerId,
      endedBy: input.requesterId } }]);
  const replayed = await readComputerControl(store, 'test', input.assistantId);
  const savedPhase = expect(replayed?.phase);
  savedPhase.toBe('unverified');
  const oldSocket = new WriterSlot(store, 'test', input, accessAllowed);
  const oldClaim = expect(await oldSocket.claim());
  oldClaim.toBe(false);
}
it('never treats a historical end as fresh closure proof', rejectsOldEndRecordsAsProof);

async function replacementGenerationClosesOnlyItsOwnWriter()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  const viewerBytes: Buffer[] = [];
  function view(bytes: Buffer)
  {
    viewerBytes.push(bytes);
  }
  function refuseViewer()
  {
    throw new Error('Viewer closed');
  }
  const viewer = viewerStream(view, refuseViewer);
  await fixture.seed([{ ...event('replacement', 'computer-assistant', 'computer.ready'),
    data: { assistantId: input.assistantId, computerId: input.computerId,
      generation: 2, podUid: 'replacement' } }]);
  await slot['refresh']();
  const currentPermission = expect(slot.allows(input.leaseId, input.writerSessionId));
  currentPermission.toBe(false);
  viewer(Buffer.from('RFB 003.008\n'));
  const viewerMessages = expect(viewerBytes);
  viewerMessages.toHaveLength(1);
  const oldSocket = new WriterSlot(store, 'test', input, accessAllowed);
  const oldClaim = expect(await oldSocket.claim());
  oldClaim.toBe(false);
}
it('closes the old generation without closing a separate read-only viewer',
  replacementGenerationClosesOnlyItsOwnWriter);

async function restartNeverReusesTheSavedLease()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  let proofCalls = 0;
  function proveDrain()
  {
    proofCalls += 1;
    return Promise.resolve('untrusted-after-restart');
  }
  const unknown = await endWriter(store, 'test', { ...returnInput(input),
    commandId: 'restart-command', reason: leaseExamples.ProxyFailed }, proveDrain, accessAllowed);
  const closurePhase = expect(unknown.phase);
  closurePhase.toBe('closure_unknown');
  const deliveryChecks = expect(proofCalls);
  deliveryChecks.toBe(0);
  const savedPhase = expect((await readComputerControl(store, 'test', input.assistantId))?.phase);
  savedPhase
    .toBe('closure_unknown');
  const oldSocket = new WriterSlot(store, 'test', input, accessAllowed);
  const oldClaim = expect(await oldSocket.claim());
  oldClaim.toBe(false);
}
it('marks a saved lease unknown after local writer state is lost',
  restartNeverReusesTheSavedLease);

async function recordsRevocationAfterAccessIsLost()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  function removedAccess(): Promise<void>
  {
    return Promise.reject(new Error('Member removed'));
  }
  function proveDrain()
  {
    return Promise.resolve('pod-drain');
  }
  const ended = await endWriter(store, 'test', { ...returnInput(input),
    commandId: 'revoked-command', reason: leaseExamples.Revoked }, proveDrain, removedAccess);
  const closurePhase = expect(ended.phase);
  closurePhase.toBe('ended');
  const savedReason = expect(ended.reason);
  savedReason.toBe('revoked');
  const workAllowed = expect(ended.canStartNewWork);
  workAllowed.toBe(false);
  const permissionAfterRevocation = expect(slot.allows(input.leaseId, input.writerSessionId));
  permissionAfterRevocation.toBe(false);
}
it('records a proved revocation without the former requester access',
  recordsRevocationAfterAccessIsLost);


/** Pin the writer identities and command hashes independently of the event definitions. */
function expectWriterRecord(event: StoredEvent['event'], type: string, commandId: string,
  id: string, system = false)
{
  const principal = system
    ? { kind: leaseExamples.System, id: 'writer-closure' }
    : { kind: leaseExamples.Human, id: 'alice' };
  const recordedSilo = expect(event.silo);
  recordedSilo.toBe('test');
  const recordedSubject = expect(event.subject);
  recordedSubject.toBe('computer-assistant');
  const recordedSource = expect(event.source);
  recordedSource.toBe('opencrane-server');
  const recordedPrincipal = expect(event.principal);
  recordedPrincipal.toEqual(principal);
  const recordedType = expect(event.type);
  recordedType.toBe(type);
  const recordedCommand = expect(event.commandId);
  recordedCommand.toBe(commandId);
  const recordedId = expect(event.id);
  recordedId.toBe(id);
}

/** Read the events added by one writer command sequence. */
async function writerEvents(store: Awaited<ReturnType<typeof setup>>['store'], position: number)
{
  const records = store.readStream('computer-assistant', position + 1);
  const saved: StoredEvent['event'][] = [];
  for await (const record of records)
    saved.push(record.event);
  return saved;
}

/** Compare saved data through renewal and return without reading an unchecked append argument. */
async function recordsWriterLifecycle()
{
  const { store, input } = await setup();
  const position = await store.head('computer-assistant');
  await grantWriter(store, 'test', input, accessAllowed);
  const slot = new WriterSlot(store, 'test', input, accessAllowed);
  const initialClaim = expect(await slot.claim());
  initialClaim.toBe(true);
  const expiry = new Date(Date.parse(input.expiresAt) + 1000);
  const renewal = { ...input, commandId: 'renew-command', expiresAt: expiry.toISOString() };
  await renewWriter(store, 'test', renewal, accessAllowed);
  const returning = returnInput(input);
  await returnWriter(store, 'test', returning, accessAllowed);
  function drain()
  {
    return Promise.resolve('pod-drain');
  }
  const ending = { ...returning, commandId: 'end-command', reason: leaseExamples.Returned } as const;
  await endWriter(store, 'test', ending, drain, accessAllowed);

  const saved = await writerEvents(store, position);
  const recordCount = expect(saved);
  recordCount.toHaveLength(4);
  const [start, renewed, returned, ended] = saved;
  if (!start || !renewed || !returned || !ended)
    throw new Error('Missing a saved writer event');
  expectWriterRecord(start, 'takeover.started', 'start-command',
    '3d94031653ccda5eab3ac19df26b652bb6d57a39521ebc0fb79a96caa0e661d9');
  expectWriterRecord(renewed, 'takeover.renewed', 'renew-command',
    '9239dffb28f308d8149c17f75b2d23c18cfd0299e9a168af0d9e0bd181f3485b');
  expectWriterRecord(returned, 'takeover.return_requested', 'return-command',
    '365e73474a46de31390501fe4da0535db6590d4dc4cfdb94bde77240829336b7');
  expectWriterRecord(ended, 'takeover.ended', 'end-command',
    '21d650466c648c6b50cd2c83429af2dfad2798cb08669747216881792ca890c7');
  const { commandId: _returnId, ...common } = returning;
  const lease = { ...common, proxyInstanceId: writerProxyInstanceId,
    originalExpiresAt: input.originalExpiresAt };
  const first = { ...lease, expiresAt: input.expiresAt, affectedTurnIds: [], quietReceiptId: 'paused' };
  const next = { ...lease, expiresAt: renewal.expiresAt };
  const startFields = expect(start.data);
  startFields.toEqual(first);
  const renewalFields = expect(renewed.data);
  renewalFields.toEqual(next);
  const returnFields = expect(returned.data);
  returnFields.toEqual(common);
  const endedAt = ended.data['endedAt'];
  if (typeof endedAt !== 'string')
    throw new Error('Missing end time');
  const endTime = new Date(endedAt);
  const isoTime = expect(endTime.toISOString());
  isoTime.toBe(endedAt);
  const endingFields = { ...common, reason: leaseExamples.Returned, closureReceiptId: 'pod-drain',
    startedAt: start.time, endedAt, canStartNewWork: true };
  const closureFields = expect(ended.data);
  closureFields.toEqual(endingFields);
}

/** A system closure without proof must never be saved in the name of the member. */
async function recordsUnconfirmedClosure()
{
  const { store, input } = await setup();
  await grantWriter(store, 'test', input, accessAllowed);
  const position = await store.head('computer-assistant');
  const closing = returnInput(input);
  const command = { ...closing, commandId: 'unknown-command', reason: leaseExamples.Disconnected } as const;
  function unavailable()
  {
    return Promise.resolve(undefined);
  }
  await endWriter(store, 'test', command, unavailable, accessAllowed);
  const saved = await writerEvents(store, position);
  const recordCount = expect(saved);
  recordCount.toHaveLength(1);
  const [row] = saved;
  if (!row)
    throw new Error('Missing the saved closure');
  expectWriterRecord(row, 'takeover.closure_unknown', 'unknown-command',
    'a893e527844c56257c328ff29a77df24943f4954a10711c8ff468eca23fe3ce5', true);
  const { commandId: _returnId, ...common } = closing;
  const expected = { ...common, requestedEndReason: leaseExamples.Disconnected };
  const closureFields = expect(row.data);
  closureFields.toEqual(expected);
}

it('saves the member, command IDs and exact records through a writer return', recordsWriterLifecycle);
it('saves an unconfirmed disconnect as a system action', recordsUnconfirmedClosure);
