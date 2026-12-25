import { expect, it, vi } from 'vitest';
import type { CodexRequests } from '../../src/codex/notifications/requests.types.ts';
import { routineThreads } from '../../src/turns/threads/routine-threads.ts';
import type { Turn } from '../../src/turns/input/turn-frame.types.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { restrictedExecution } from '../support/bridge-examples.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { fixture } from '../bridge/bridge-gate-fixture.ts';

type Computer = Awaited<ReturnType<typeof fixture>>;
const Refusal = {
  Capacity: 'capacity',
  Expired: 'expired request',
  StartupTimeout: 'expiry during startup',
  Opening: 'open',
  NativeStart: 'native start',
} as const;
type Failure = typeof Refusal[keyof typeof Refusal];
const CancelDuring = {
  Opening: Refusal.Opening,
  Starting: 'start',
  Closing: 'close',
} as const;
type PreparationStage = typeof CancelDuring[keyof typeof CancelDuring];
const routineTurn = 'routine-turn';
const task = 'chat_turn';

function preparation(expiresAt = Date.now() + 50_000)
{
  return { type: BridgeExample.Prepare, id: routineTurn, conversationId: 'routine-chat',
    assistantId: 'assistant', requesterId: 'carol', expiresAt };
}

async function startPrivate(computer: Computer, id: string, threadId: string)
{
  const turn = { type: BridgeExample.Turn, id, conversationId: id, requesterId: id,
    assistantId: 'assistant', executionMode: restrictedExecution, text: 'Hello',
    token: 'initial', expiresAt: Date.now() + 60_000 };
  computer.send(turn);
  function running()
  {
    const startedCalls = expect(computer.calls);
    startedCalls.toContain(`turn/start:${threadId}`);
  }
  await vi.waitFor(running);
  await computer.flush();
}

function isTurnStart(call: string)
{
  return call.startsWith('turn/start:');
}

function isFailure(frame: JsonObject)
{
  return frame['type'] === BridgeExample.Failed;
}

async function routineFixture(failure: Failure)
{
  const sessions: { closed: boolean }[] = [];
  const nativeStart = Promise.withResolvers<void>();
  const releaseStart = Promise.withResolvers<void>();
  let failPreparation = false;
  function privateSession()
  {
    if (failPreparation && failure === Refusal.Opening) {
      return Promise.reject(new Error('private-startup-canary'));
    }
    const lifetime = Promise.withResolvers<void>();
    const state = { closed: false };
    sessions.push(state);
    function close()
    {
      state.closed = true;
      lifetime.resolve();
    }
    async function rpc<Method extends keyof CodexRequests>(
      method: Method, params: CodexRequests[Method],
    )
    {
      if (failPreparation && method === SessionExample.StartThread) {
        if (failure === Refusal.NativeStart)
          throw new Error('private-startup-canary');
        if (failure === Refusal.StartupTimeout) {
          nativeStart.resolve();
          await releaseStart.promise;
        }
      }
      return computer.driver.rpc(method, params);
    }
    return Promise.resolve({ rpc, close, closed: lifetime.promise });
  }
  const computer: Computer = await fixture(true, undefined, privateSession);
  function failNextPreparation()
  {
    failPreparation = true;
  }
  return { computer, sessions, nativeStart, releaseStart, failNextPreparation };
}

function isPreparationRefusal(frame: JsonObject)
{
  return frame['type'] === BridgeExample.PrepareRefused && frame['id'] === routineTurn;
}

async function isolatesPreparationFailure(failure: Failure)
{
  const test = await routineFixture(failure);
  const { computer, sessions, nativeStart, releaseStart } = test;
  try {
    await startPrivate(computer, 'alice', 'thread-1');
    const expectedGrants = ['thread-1'];
    if (failure === Refusal.Capacity) {
      await startPrivate(computer, 'bob', 'thread-2');
      expectedGrants.push('thread-2');
    }
    const initialGrants = expect([...computer.grants]);
    initialGrants.toEqual(expectedGrants);
    test.failNextPreparation();
    const request = preparation();
    if (failure === Refusal.Expired)
      request.expiresAt = Date.now() - 1;
    if (failure === Refusal.StartupTimeout) {
      // Advance only preparation's expiry timer; leave the real socket running.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    }
    computer.send(request);
    if (failure === Refusal.StartupTimeout) {
      await nativeStart.promise;
      await vi.advanceTimersByTimeAsync(50_001);
      const expiredSession = expect(sessions[1]?.closed);
      expiredSession.toBe(true);
      releaseStart.resolve();
      vi.useRealTimers();
    }
    function preparationSettled()
    {
      const received = computer.frames.some(isPreparationRefusal);
      const preparationOutcome = expect(received || computer.socket.readyState === computer.socket.CLOSED);
      preparationOutcome.toBe(true);
    }
    await vi.waitFor(preparationSettled);
    const socketAfterRefusal = expect.soft(computer.socket.readyState);
    socketAfterRefusal.toBe(computer.socket.OPEN);
    const retainedGrants = expect.soft([...computer.grants]);
    retainedGrants.toEqual(expectedGrants);
    const firstSession = expect.soft(sessions[0]?.closed);
    firstSession.toBe(false);
    if (failure === Refusal.Capacity) {
      const secondSession = expect.soft(sessions[1]?.closed);
      secondSession.toBe(false);
    }
    if (failure === Refusal.NativeStart || failure === Refusal.StartupTimeout) {
      const failedSession = expect.soft(sessions[1]?.closed);
      failedSession.toBe(true);
    }
    const preparationFrames = expect.soft(computer.frames);
    preparationFrames.toContainEqual({
      type: BridgeExample.PrepareRefused, id: routineTurn });
    const nativeStarts = expect(computer.calls.filter(isTurnStart));
    nativeStarts.toHaveLength(expectedGrants.length);
    const terminalFailures = expect(computer.frames.filter(isFailure));
    terminalFailures.toEqual([]);
    const publicFrames = expect(JSON.stringify(computer.frames));
    publicFrames.not.toContain('private-startup-canary');
    const currentSocket = expect(computer.socket.readyState);
    currentSocket.toBe(computer.socket.OPEN);
    await computer.flush();
    for (const threadId of expectedGrants) {
      computer.channel.notification({ method: SessionExample.MessageDelta, params: {
        threadId, itemId: `reply-${threadId}`, delta: `still-running-${threadId}` } });
    }
    await computer.flush();
    for (const threadId of expectedGrants) {
      const continuedOutput = expect(JSON.stringify(computer.frames));
      continuedOutput.toContain(`still-running-${threadId}`);
    }
  } finally {
    vi.useRealTimers();
    releaseStart.resolve();
    await computer.close();
  }
}

const failures: Failure[] = [Refusal.Capacity, Refusal.Expired, Refusal.StartupTimeout,
  Refusal.Opening, Refusal.NativeStart];
it.each(failures)('keeps unrelated private turns and the bridge open after %s refusal',
  isolatesPreparationFailure);

function privatePreparation(threadId: string)
{
  const lifetime = Promise.withResolvers<void>();
  const startup = Promise.withResolvers<void>();
  const close = vi.fn();
  const started = Promise.withResolvers<void>();
  async function rpc()
  {
    started.resolve();
    await startup.promise;
    return { thread: { id: threadId, ephemeral: true, path: null } };
  }
  const session = { rpc, close, closed: lifetime.promise };
  return { session, lifetime, startup, started };
}

function trackCleanup(work: Promise<void>)
{
  return work;
}

async function keepsReplacementAfterCancellation(stage: PreparationStage)
{
  const original = privatePreparation('original-thread');
  const replacement = privatePreparation('replacement-thread');
  const opened = Promise.withResolvers<void>();
  const releaseOpen = Promise.withResolvers<void>();
  let opens = 0;
  async function open()
  {
    opens++;
    if (opens === 1) {
      opened.resolve();
      await releaseOpen.promise;
      return original.session;
    }
    return replacement.session;
  }
  const threads = routineThreads(open, trackCleanup);
  const request = preparation();
  function outcome<Reason>(error: Reason): Error
  {
    if (!(error instanceof Error))
      throw new Error('Unexpected cancellation result', { cause: error });
    return error;
  }
  try {
    const firstAttempt = threads.prepare(request, 0);
    const firstOutcome = firstAttempt.catch(outcome);
    await opened.promise;
    if (stage !== CancelDuring.Opening) {
      releaseOpen.resolve();
      await original.started.promise;
    }
    if (stage === CancelDuring.Closing) {
      original.startup.resolve();
      await firstOutcome;
    }
    threads.cancel(routineTurn, 'routine-chat');
    replacement.startup.resolve();
    const recovered = await threads.prepare(request, 0);
    const newThread = expect(recovered.threadId);
    newThread.toBe('replacement-thread');
    releaseOpen.resolve();
    original.startup.resolve();
    if (stage !== CancelDuring.Closing) {
      const previousReply = expect(await firstOutcome);
      previousReply.toBeInstanceOf(Error);
    }
    original.lifetime.resolve();
    await original.session.closed;
    const activeThreads = expect(threads.size);
    activeThreads.toBe(1);
    const firstClose = expect(original.session.close);
    firstClose.toHaveBeenCalledTimes(1);
    const secondClose = expect(replacement.session.close);
    secondClose.not.toHaveBeenCalled();
    const turn: Turn = { ...request, threadId: 'replacement-thread',
      executionMode: restrictedExecution, taskKind: task, text: 'Hello',
      token: 'preparing', omittedAttachments: 0 };
    const taken = threads.take(turn);
    const takenSession = expect(taken.session);
    takenSession.toBe(replacement.session);
    threads.cancel(turn.id, turn.conversationId);
    const latePreparation = expect(threads.prepare(request, 0));
    await latePreparation.rejects.toThrow('Routine thread unavailable');
    const attempts = expect(opens);
    attempts.toBe(2);
  } finally {
    releaseOpen.resolve();
    original.startup.resolve();
    original.lifetime.resolve();
    replacement.startup.resolve();
    replacement.lifetime.resolve();
    threads.stop();
  }
}

it.each([CancelDuring.Opening, CancelDuring.Starting, CancelDuring.Closing] as const)(
  'keeps a replacement preparation when cancelled %s work finishes late',
  keepsReplacementAfterCancellation);
