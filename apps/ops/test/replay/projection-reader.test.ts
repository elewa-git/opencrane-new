import { setImmediate } from 'node:timers/promises';
import { mock } from 'node:test';
import { TimeoutError } from '@nats-io/transport-node';
import { decodeEvent, type StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { EventReadTimeoutError } from '@opencrane/projections/event-range';
import type {
  EventSource, RecoverProjectionRead,
} from '@opencrane/projections/models/event-source';
import type { Projection } from '@opencrane/projections/models/projection';
import type { Db, Query } from '@opencrane/projections/db';
import { afterEach, expect, it, vi } from 'vitest';
import { createLiveProjectionRunner } from '../../src/projector/projection-reader.ts';

function saved(sequence: number, delta = false): StoredEvent {
  const type = delta ? 'agent.message_delta' : 'message.posted';
  const contents = { conversationId: 'chat', utterance: 'test', contentType: 'text' };
  const data = delta
    ? { ...contents, turnId: 'turn', messageId: 'reply' }
    : { ...contents, authorId: 'member', authorKind: 'human' };
  const event = envelope('test', 'conversation-chat', type, data, 'event-' + sequence);
  return { sequence, event };
}

function storage() {
  let checkpoint = 0;
  function query(sql: string, parameters?: unknown[]) {
    let rows: Record<string, unknown>[] = [];
    if (sql.startsWith('SELECT sequence')) {
      rows = [{ sequence: checkpoint }];
    } else if (sql.startsWith('UPDATE projection_checkpoints')) {
      checkpoint = Number(parameters?.[1]);
    }
    return Promise.resolve({ rows });
  }
  function emptyQuery() {
    return Promise.resolve({ rows: [] });
  }
  async function transaction<Result>(work: (tx: Query) => Promise<Result>) {
    return work(db);
  }
  const db: Db = { query: emptyQuery, transaction };
  vi.spyOn(db, 'query').mockImplementation(query);
  function readCheckpoint() {
    return checkpoint;
  }
  return { db, checkpoint: readCheckpoint };
}

function fixture(source: EventSource) {
  const { db, checkpoint } = storage();
  const stop = new AbortController();
  const logger = createLogger('projection-reader-test', { level: 'silent' });
  const info = vi.spyOn(logger, 'info');
  const warn = vi.spyOn(logger, 'warn');
  const error = vi.spyOn(logger, 'error');
  const apply = vi.fn<Projection['apply']>().mockResolvedValue(undefined);
  const applyReplies = vi.fn<NonNullable<Projection['applyReplies']>>()
    .mockResolvedValue(undefined);
  const completeRebuild = vi.fn<NonNullable<Projection['completeRebuild']>>()
    .mockResolvedValue(undefined);
  const projection: Projection = {
    name: 'test', create: vi.fn(), drop: vi.fn(), apply, applyReplies, completeRebuild,
  };
  const run = createLiveProjectionRunner(db, source, logger, stop.signal);
  return { db, checkpoint, stop, logger, projection, run, apply, applyReplies, completeRebuild,
    info, warn, error };
}

function reset() {
  mock.timers.reset();
  vi.restoreAllMocks();
}
afterEach(reset);

async function advanceTime(ms: number) {
  mock.timers.tick(ms);
  await setImmediate();
}

it('recovers a temporary failure reading the captured head', async () => {
  const timeout = new TimeoutError();
  const head = vi.fn<EventSource['head']>().mockRejectedValueOnce(timeout).mockResolvedValue(0);
  const subscribe = vi.fn<EventSource['subscribe']>();
  const { run, projection, completeRebuild, warn, info } = fixture({ head, subscribe });

  await run(projection);

  expect(head).toHaveBeenCalledTimes(2);
  expect(subscribe).not.toHaveBeenCalled();
  expect(completeRebuild).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith(expect.objectContaining({
    err: timeout, operation: 'Projection head read', attempts: 1,
  }), expect.any(String));
  expect(info).toHaveBeenCalledWith({ operation: 'Projection head read', attempts: 1 },
    'Projection head read recovered');
});

function waitUntilAborted(signal: AbortSignal | undefined) {
  const blocked = Promise.withResolvers<void>();
  if (!signal || signal.aborted) {
    throw new Error('Expected an active source read');
  }
  function release() {
    blocked.resolve();
  }
  signal.addEventListener('abort', release, { once: true });
  return blocked.promise;
}

it('cancels an in-flight head read before the source can return', async () => {
  const started = Promise.withResolvers<AbortSignal | undefined>();
  const released = Promise.withResolvers<number>();
  async function readHead(
    _subject?: string, _deadline?: number, _includeConversationCloses?: boolean, signal?: AbortSignal,
  ) {
    started.resolve(signal);
    if (!signal) {
      return released.promise;
    }
    await waitUntilAborted(signal);
    signal.throwIfAborted();
    return 0;
  }
  const head = vi.fn(readHead);
  const subscribe = vi.fn<EventSource['subscribe']>();
  const { run, projection, stop, completeRebuild, warn } = fixture({ head, subscribe });
  const reason = new Error('Worker stopped');
  function failure(error: unknown) {
    return error;
  }
  const outcome = run(projection).catch(failure);
  try {
    const sourceSignal = await started.promise;
    stop.abort(reason);

    expect(sourceSignal).toBe(stop.signal);
    await expect(Promise.race([outcome, setImmediate()])).resolves.toBe(reason);
    expect(head).toHaveBeenCalledTimes(1);
    expect(subscribe).not.toHaveBeenCalled();
    expect(completeRebuild).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  } finally {
    released.resolve(0);
    await outcome;
  }
});

const repeatRead: RecoverProjectionRead = async function repeatRead(_operation, read) {
  await Promise.all([read(), read()]);
  await read();
};

it.each(['application', 'history inspection', 'history with a gap'])(
  'refuses incomplete %s in public run', async stage => {
    const inspecting = stage !== 'application';
    const head = vi.fn<EventSource['head']>().mockResolvedValue(inspecting ? 2 : 1);
    async function* events() {
      await Promise.resolve();
      if (inspecting) {
        yield saved(1);
      }
      if (stage === 'history with a gap') {
        yield saved(3);
      }
    }
    const subscribe = vi.fn(events);
    const source = { head, subscribe };
    const { db, logger, projection, checkpoint, apply, completeRebuild } = fixture(source);
    const prepare = vi.fn<NonNullable<Projection['prepare']>>().mockResolvedValue(apply);
    projection.prepare = prepare;
    if (inspecting) {
      async function inspect(history: AsyncIterable<StoredEvent>) {
        for await (const stored of history) {
          expect(stored.sequence).toBe(1);
        }
      }
      projection.inspectHistory = inspect;
    }

    const runner = new ProjectionRunner(db, source, logger);
    await expect(runner.run(projection, { recoverRead: repeatRead }))
      .rejects.toThrow('EVENTS stream is incomplete');
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(checkpoint()).toBe(0);
    expect(prepare).not.toHaveBeenCalled();
    expect(completeRebuild).not.toHaveBeenCalled();
  });

it('cannot advance the head or event iterator twice for a successful public read', async () => {
  const head = vi.fn<EventSource['head']>().mockResolvedValue(2);
  async function* events() {
    await Promise.resolve();
    yield saved(1);
    yield saved(2);
  }
  const subscribe = vi.fn(events);
  const source = { head, subscribe };
  const { db, logger, projection, checkpoint, apply, completeRebuild } = fixture(source);
  const runner = new ProjectionRunner(db, source, logger);

  await runner.run(projection, { recoverRead: repeatRead });

  expect(head).toHaveBeenCalledTimes(1);
  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(apply.mock.calls.map(appliedPosition)).toEqual([1, 2]);
  expect(checkpoint()).toBe(2);
  expect(completeRebuild).toHaveBeenCalledTimes(1);
});

it('rejects when the recovery callback returns after catching a source error', async () => {
  const permanent = new Error('Permanent source failure');
  const head = vi.fn<EventSource['head']>().mockResolvedValue(1);
  function events(): never {
    throw permanent;
  }
  const subscribe = vi.fn(events);
  const source = { head, subscribe };
  const { db, logger, projection, checkpoint, completeRebuild } = fixture(source);
  const runner = new ProjectionRunner(db, source, logger);
  const catchRead: RecoverProjectionRead = async function catchRead(_operation, read) {
    try {
      await read();
    } catch {
      return;
    }
  };

  await expect(runner.run(projection, { recoverRead: catchRead })).rejects.toBe(permanent);

  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(checkpoint()).toBe(0);
  expect(completeRebuild).not.toHaveBeenCalled();
});

it('rejects when the recovery callback skips the event read', async () => {
  const head = vi.fn<EventSource['head']>().mockResolvedValue(1);
  const subscribe = vi.fn<EventSource['subscribe']>();
  const source = { head, subscribe };
  const { db, logger, projection, checkpoint, completeRebuild } = fixture(source);
  const runner = new ProjectionRunner(db, source, logger);
  const skipEvent: RecoverProjectionRead = function skipEvent(operation, read) {
    return operation === 'head' ? read() : Promise.resolve();
  };

  await expect(runner.run(projection, { recoverRead: skipEvent }))
    .rejects.toThrow('Projection read recovery did not attempt a read');

  expect(subscribe).not.toHaveBeenCalled();
  expect(checkpoint()).toBe(0);
  expect(completeRebuild).not.toHaveBeenCalled();
});

function subscriptionPosition([fromSequence]: readonly [number, ...unknown[]]) {
  return fromSequence;
}

function appliedPosition([, , position]: Parameters<Projection['apply']>) {
  return position;
}

function storedPosition(stored: StoredEvent) {
  return stored.sequence;
}

it('closes a suspended read and resumes at the missing event without splitting a reply batch',
  async () => {
    const blocked = Promise.withResolvers<void>();
    const closing = Promise.withResolvers<void>();
    const finishClosing = Promise.withResolvers<void>();
    const deadlines: AbortController[] = [];
    const closed = vi.fn();
    function deadline() {
      const controller = new AbortController();
      deadlines.push(controller);
      return controller.signal;
    }
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(deadline);
    const head = vi.fn<EventSource['head']>().mockResolvedValue(4);
    async function* events(fromSequence: number, signal?: AbortSignal) {
      try {
        if (fromSequence === 1) {
          yield saved(1);
          yield saved(2, true);
          const released = waitUntilAborted(signal);
          blocked.resolve();
          await released;
          return;
        }
        yield saved(3, true);
        yield saved(4);
      } finally {
        if (fromSequence === 1) {
          closing.resolve();
          await finishClosing.promise;
        }
        closed(fromSequence, signal?.aborted);
      }
    }
    const subscribe = vi.fn(events);
    const { run, projection, checkpoint, apply, applyReplies, completeRebuild, warn, info }
      = fixture({ head, subscribe });
    const work = run(projection);
    await blocked.promise;
    expect(checkpoint()).toBe(1);
    expect(applyReplies).not.toHaveBeenCalled();

    deadlines.at(-1)!.abort();
    await closing.promise;
    try {
      expect(subscribe.mock.calls.map(subscriptionPosition)).toEqual([1]);
    } finally {
      finishClosing.resolve();
      await work;
    }

    expect(head).toHaveBeenCalledTimes(1);
    expect(subscribe.mock.calls.map(subscriptionPosition)).toEqual([1, 3]);
    expect(closed.mock.calls).toEqual([[1, true], [3, true]]);
    const batch = applyReplies.mock.calls[0]?.[1];
    expect(batch?.map(storedPosition)).toEqual([2, 3]);
    expect(applyReplies).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls.map(appliedPosition)).toEqual([1, 4]);
    expect(checkpoint()).toBe(4);
    expect(completeRebuild).toHaveBeenCalledTimes(1);
    const retry = warn.mock.calls[0]?.[0];
    expect(retry).toMatchObject({ operation: 'Projection event read', attempts: 1 });
    expect(retry).toHaveProperty('err', expect.any(EventReadTimeoutError));
    expect(info).toHaveBeenCalledWith({ operation: 'Projection event read', attempts: 1 },
      'Projection event read recovered');
  });

it('resumes metadata input for the same history inspection before applying any events', async () => {
  const head = vi.fn<EventSource['head']>().mockResolvedValue(2);
  let interrupted = false;
  async function* events(fromSequence: number) {
    await Promise.resolve();
    if (fromSequence === 1) {
      yield saved(1);
      if (!interrupted) {
        interrupted = true;
        throw new TimeoutError();
      }
    }
    yield saved(2);
  }
  const subscribe = vi.fn(events);
  const { run, projection, checkpoint, completeRebuild } = fixture({ head, subscribe });
  const inspected: number[] = [];
  async function inspect(eventsToInspect: AsyncIterable<StoredEvent>) {
    for await (const stored of eventsToInspect) {
      expect(checkpoint()).toBe(0);
      inspected.push(stored.sequence);
    }
  }
  const inspectHistory = vi.fn(inspect);
  projection.inspectHistory = inspectHistory;

  await run(projection);

  expect(inspectHistory).toHaveBeenCalledTimes(1);
  expect(inspected).toEqual([1, 2]);
  expect(subscribe.mock.calls.map(subscriptionPosition)).toEqual([1, 2, 1]);
  expect(checkpoint()).toBe(2);
  expect(completeRebuild).toHaveBeenCalledTimes(1);
});

it.each(['run', 'rebuild'] as const)('keeps an ordinary runner %s strict', async method => {
  const timeout = new TimeoutError();
  const head = vi.fn<EventSource['head']>().mockResolvedValue(2);
  async function* events() {
    await Promise.resolve();
    yield saved(1);
    throw timeout;
  }
  const subscribe = vi.fn(events);
  const source = { head, subscribe };
  const { db, checkpoint, logger, projection, completeRebuild, warn } = fixture(source);
  async function inspect(eventsToInspect: AsyncIterable<StoredEvent>) {
    for await (const stored of eventsToInspect) {
      expect(stored.sequence).toBe(1);
    }
  }
  projection.inspectHistory = inspect;
  const runner = new ProjectionRunner(db, source, logger);

  await expect(runner[method](projection)).rejects.toBe(timeout);

  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(warn).not.toHaveBeenCalled();
  expect(checkpoint()).toBe(0);
  expect(completeRebuild).not.toHaveBeenCalled();
});

it.each([
  ['gap', 'EVENTS stream is incomplete'],
  ['early end', 'EVENTS stream is incomplete'],
  ['permanent source error', 'Permanent source failure'],
  ['malformed event', 'Invalid stored event'],
])('stops on %s without retrying', async (mode, message) => {
  const head = vi.fn<EventSource['head']>().mockResolvedValue(3);
  const permanent = new Error('Permanent source failure');
  async function* events() {
    await Promise.resolve();
    yield saved(1);
    if (mode === 'gap') yield saved(3);
    if (mode === 'permanent source error') throw permanent;
    if (mode === 'malformed event') {
      const data = Buffer.from('{"type":"message.posted"}');
      const event = decodeEvent(data, 'ev.conversation.chat');
      yield { sequence: 2, event };
    }
  }
  const subscribe = vi.fn(events);
  const { run, projection, checkpoint, apply, completeRebuild, warn } = fixture({ head, subscribe });

  await expect(run(projection)).rejects.toThrow(message);

  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(checkpoint()).toBe(1);
  expect(apply).toHaveBeenCalledTimes(1);
  expect(completeRebuild).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});

it('cancels a suspended read without opening another subscription', async () => {
  const blocked = Promise.withResolvers<void>();
  const closed = vi.fn();
  const head = vi.fn<EventSource['head']>().mockResolvedValue(1);
  async function* events(_fromSequence: number, signal?: AbortSignal) {
    try {
      const released = waitUntilAborted(signal);
      blocked.resolve();
      await released;
      yield saved(1);
    } finally {
      closed();
    }
  }
  const subscribe = vi.fn(events);
  const { run, projection, stop, checkpoint, warn } = fixture({ head, subscribe });
  const reason = new Error('Worker stopped');
  const rejected = expect(run(projection)).rejects.toBe(reason);
  await blocked.promise;

  stop.abort(reason);
  await rejected;

  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(closed).toHaveBeenCalledTimes(1);
  expect(checkpoint()).toBe(0);
  expect(warn).not.toHaveBeenCalled();
});

it('cancels a scheduled read retry during backoff', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const head = vi.fn<EventSource['head']>().mockResolvedValue(1);
  function events(): never {
    throw new TimeoutError();
  }
  const subscribe = vi.fn(events);
  const { run, projection, stop, checkpoint, warn, info } = fixture({ head, subscribe });
  const reason = new Error('Worker stopped');
  const rejected = expect(run(projection)).rejects.toBe(reason);
  await advanceTime(0);
  expect(warn).toHaveBeenCalledTimes(1);

  stop.abort(reason);
  await rejected;
  await advanceTime(1500);

  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(checkpoint()).toBe(0);
  expect(info).not.toHaveBeenCalled();
});

it('retries only the missing event and reports exhaustion without advancing the checkpoint',
  async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const head = vi.fn<EventSource['head']>().mockResolvedValue(2);
    const timeout = new TimeoutError();
    async function* events(fromSequence: number) {
      await Promise.resolve();
      if (fromSequence === 1) yield saved(1);
      throw timeout;
    }
    const subscribe = vi.fn(events);
    const { run, projection, checkpoint, completeRebuild, warn, error } = fixture({ head, subscribe });
    const rejected = expect(run(projection)).rejects.toMatchObject({
      message: 'Projection event read recovery exhausted', cause: timeout,
    });
    await advanceTime(0);
    for (const wait of [100, 200, 400, 800]) {
      await advanceTime(wait);
    }
    await rejected;

    expect(subscribe.mock.calls.map(subscriptionPosition)).toEqual([1, 2, 2, 2, 2]);
    expect(checkpoint()).toBe(1);
    expect(completeRebuild).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(4);
    expect(error).toHaveBeenCalledWith(
      { operation: 'Projection event read', attempts: 4 }, 'Projection event read recovery exhausted');
  });

it.each(['apply', 'prepare', 'inspectHistory', 'completeRebuild', 'query', 'transaction', 'lock'] as const)(
  'propagates the same timeout thrown by %s without recovery', async stage => {
    const head = vi.fn<EventSource['head']>().mockResolvedValue(1);
    async function* events() {
      await Promise.resolve();
      yield saved(1);
    }
    const subscribe = vi.fn(events);
    const { run, projection, db, warn } = fixture({ head, subscribe });
    const timeout = new EventReadTimeoutError(new Error('Work failed'));
    const failed = vi.fn<() => Promise<never>>().mockRejectedValue(timeout);
    if (stage === 'query' || stage === 'transaction' || stage === 'lock') {
      db[stage] = failed;
    } else {
      projection[stage] = failed;
    }

    await expect(run(projection)).rejects.toBe(timeout);

    expect(failed).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
