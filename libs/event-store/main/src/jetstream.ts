/**
 * @file Save conditional writes and read ordered events through NATS JetStream.
 *
 * This is the only file in the package that uses the NATS client. The server and ops open the
 * store here, and everything else works through EventStore.
 */
import {
  jetstream,
  jetstreamManager,
  JetStreamApiError,
  type JetStreamClient,
  type JetStreamManager,
  type MsgRequest,
  type StreamConfig,
} from "@nats-io/jetstream";
import {
  TimeoutError,
  type NatsConnection,
} from "@nats-io/transport-node";

import { AppendRefusal, AppendStatus } from '@opencrane/event-store-receipts';
import type { EventEnvelope } from "@opencrane/events-envelope/types";

import { systemClock, type Clock } from '@opencrane/event-store-nats-connection/clock';
import { confirmedAppend, savedAppend, unavailableAppend, rejectedAppend,
  recoverAppend, previousAppend } from './append-result.ts';
import { connectNats, isEventStoreUnavailable } from "@opencrane/event-store-nats-connection";
import {
  decodeEvent,
  matchesConversationRead,
  sameCommand,
  wireSubject,
  type StoredEvent,
} from "./contract.ts";
import { validateCommand } from "./append-checks.logic.ts";
import type { AppendCommand } from "./models/append-command.model.ts";
import type { AppendResult } from "./models/append-result.model.ts";
import { readSubject, conversationReadSubject } from './read-subjects.logic.ts';

const streamName = "EVENTS";
const requestMs = 250;
const readMs = 1_000;
const appendMs = 10_000;
// StreamInfo leaves out some default settings. Treat a missing setting as its default.
const defaults = {
  sealed: false,
  no_ack: false,
  discard_new_per_subject: false,
  allow_rollup_hdrs: false,
  allow_msg_ttl: false,
  allow_msg_counter: false,
  allow_msg_schedules: false,
  allow_atomic: false,
  allow_batched: false,
  mirror_direct: false,
  subject_delete_marker_ttl: 0,
  persist_mode: "default",
} satisfies Partial<StreamConfig>;

function eventsConfig(replicas: number) {
  return {
    name: "EVENTS",
    subjects: ["ev.>"],
    storage: "file",
    retention: "limits",
    num_replicas: replicas,
    max_consumers: -1,
    max_msg_size: -1,
    max_msgs: -1,
    max_msgs_per_subject: -1,
    max_bytes: -1,
    max_age: 0,
    discard: "old",
    duplicate_window: 120_000_000_000,
    deny_delete: true,
    deny_purge: true,
    ...defaults,
  } satisfies Partial<StreamConfig>;
}

// Make this list fail type checking when the SDK adds a configuration field.
type OtherChecks = {
  [Key in Exclude<keyof StreamConfig, keyof ReturnType<typeof eventsConfig>>]-?:
    (config: StreamConfig) => boolean;
};
const otherChecks = {
  mirror: ({ mirror }) => mirror === undefined,
  sources: ({ sources }) => sources === undefined,
  republish: ({ republish }) => republish === undefined,
  subject_transform: ({ subject_transform }) => subject_transform === undefined,
  consumer_limits: ({ consumer_limits }) =>
    (consumer_limits?.inactive_threshold ?? 0) === 0 &&
    (consumer_limits?.max_ack_pending ?? 0) === 0,
  first_seq: ({ first_seq }) =>
    first_seq === undefined || first_seq === 0 || first_seq === 1,
  compression: ({ compression }) =>
    compression === undefined || compression === "none" || compression === "s2",
  allow_direct: () => true,
  description: () => true,
  metadata: () => true,
  placement: () => true,
} satisfies OtherChecks;

function verifyEventsConfig(config: StreamConfig, replicas: number): void {
  for (const [key, expected] of Object.entries(eventsConfig(replicas))) {
    const actual: unknown = Reflect.get(config, key);
    const fallback: unknown = Reflect.get(defaults, key);
    if (JSON.stringify(actual ?? fallback) !== JSON.stringify(expected)) {
      throw new Error(`Incompatible EVENTS configuration: ${key}`);
    }
  }
  for (const [key, accepts] of Object.entries(otherChecks)) {
    if (!accepts(config)) {
      throw new Error(`Incompatible EVENTS configuration: ${key}`);
    }
  }
}

/** Retry temporary failures within the read deadline and stop when the caller cancels. */
async function retryRead<Value>(read: () => Promise<Value>, callerDeadline = Infinity,
  signal?: AbortSignal, clock: Clock = systemClock) {
  const deadline = Math.min(callerDeadline, clock.now() + readMs);
  let cause: unknown = new TimeoutError();
  let backoff = 25;
  while (clock.now() < deadline) {
    signal?.throwIfAborted();
    try {
      return await readBeforeDeadline(read, deadline, signal, clock);
    } catch (error) {
      signal?.throwIfAborted();
      if (!isEventStoreUnavailable(error)) {
        throw error;
      }
      cause = error;
      const remaining = deadline - clock.now();
      if (remaining <= 0) {
        break;
      }
      // Jitter retry times so many reads do not all retry together during an outage.
      const jitteredBackoff = backoff / 2 + Math.random() * backoff / 2;
      await clock.sleep(Math.min(jitteredBackoff, remaining), signal);
      backoff = Math.min(backoff * 2, 500);
    }
  }
  throw cause;
}

/**
 * Stop waiting for a read at the deadline or when the caller cancels. The read itself may still
 * finish, but its late answer is never used.
 */
export async function readBeforeDeadline<Value>(read: () => Promise<Value>, deadline: number,
  signal?: AbortSignal, clock: Clock = systemClock) {
  const expired = Promise.withResolvers<never>();
  function timeout() {
    expired.reject(new TimeoutError());
  }
  function abort() {
    const reason: unknown = signal?.reason;
    if (reason instanceof Error) {
      expired.reject(reason);
      return;
    }
    expired.reject(new Error("Event read aborted"));
  }
  const timer = new AbortController();
  const waiting = clock.sleep(Math.max(0, deadline - clock.now()), timer.signal);
  // Cancelling this timer only cleans up a completed read; caller cancellation is handled below.
  function timerCancelled() {}
  void waiting.then(timeout, timerCancelled);
  const listenerOptions = { once: true };
  signal?.addEventListener("abort", abort, listenerOptions);
  try {
    // Keep the SDK's 250 ms timeout. The outer limit also stops its last pending read.
    const pendingRead = read();
    const value = await Promise.race([pendingRead, expired.promise]);
    // A stalled event loop can deliver a reply before it runs an expired timer.
    if (clock.now() >= deadline) {
      throw new TimeoutError();
    }
    return value;
  } finally {
    timer.abort();
    signal?.removeEventListener("abort", abort);
  }
}

/** The caller opens and closes this authenticated TLS connection. */
export async function createEventStore(connection: NatsConnection, clock: Clock = systemClock) {
  // Use the SDK's normal management timeout when provisioning; keep event reads short.
  const provisioningManager = await jetstreamManager(connection);
  const manager = await jetstreamManager(connection, { timeout: requestMs, checkAPI: false });
  const client = jetstream(connection, { timeout: requestMs });
  return new EventStore(client, manager, provisioningManager, clock);
}

/** Processes use this adapter; operators create the EVENTS stream separately. */
export async function connectEventStore(env: NodeJS.ProcessEnv = process.env) {
  const connection = await connectNats(env);
  try {
    const store = await createEventStore(connection);
    return { store, close: () => connection.close() };
  } catch (error) {
    await connection.close();
    throw error;
  }
}

/**
 * Give the rest of the system its only way to save and read events in NATS. Opening and closing the
 * connection remains the caller's job.
 */
export class EventStore {
  /** Share the clock used for deadlines, so tests can advance time. */
  readonly clock: Clock;
  private readonly client: JetStreamClient;
  private readonly manager: JetStreamManager;
  private readonly provisioningManager: JetStreamManager;
  /** Keep a separate manager for creating the stream, which may take longer than an event read. */
  constructor(
    client: JetStreamClient,
    manager: JetStreamManager,
    provisioningManager: JetStreamManager = manager,
    clock: Clock = systemClock,
  ) {
    this.clock = clock;
    this.client = client;
    this.manager = manager;
    this.provisioningManager = provisioningManager;
  }

  /** Refuse an incompatible existing stream without changing its configuration. */
  async ensureStream({
    replicas = 3,
  }: { replicas?: number } = {}): Promise<void> {
    if (![1, 3, 5].includes(replicas)) {
      throw new Error("Invalid replica count");
    }
    let info;
    try {
      info = await this.provisioningManager.streams.info(streamName);
    } catch (error) {
      if (!(error instanceof JetStreamApiError) || error.code !== 10059) {
        throw error;
      }
      info = await this.provisioningManager.streams.add(eventsConfig(replicas));
    }
    verifyEventsConfig(info.config, replicas);
  }

  /** Retry a conditional publish only until the original deadline or cancellation. */
  async append(command: AppendCommand): Promise<AppendResult>
  {
    const event = validateCommand(command);
    if (!event) {
      return rejectedAppend(AppendRefusal.InvalidEvent);
    }
    const deadline = Math.min(this.clock.now() + appendMs, command.deadline ?? Infinity);
    let cause: unknown;
    const publication = { possible: false };
    let backoff = 25;
    while (this.clock.now() < deadline) {
      if (command.signal?.aborted) {
        return unavailableAppend(command.signal.reason, publication.possible);
      }
      try {
        return await this.attempt(event, command.expectedSequence, deadline, command.expectedSubject,
          command.expectedGlobalSequence, command.historyChecked, command.signal,
          command.checkAccess, publication);
      } catch (error) {
        if (command.signal?.aborted) {
          return unavailableAppend(command.signal.reason, publication.possible);
        }
        if (!isEventStoreUnavailable(error)) {
          return unavailableAppend(error, publication.possible);
        }
        cause = error;
        try {
          const remaining = deadline - this.clock.now();
          const waitMs = Math.max(0, Math.min(backoff, remaining));
          await this.clock.sleep(Math.ceil(waitMs), command.signal);
          // Stop after the final wait even if its timer wakes a fraction early.
          if (remaining <= backoff) {
            break;
          }
        } catch (error) {
          if (!command.signal?.aborted) {
            throw error;
          }
          return unavailableAppend(command.signal.reason, publication.possible);
        }
        backoff = Math.min(backoff * 2, 500);
      }
    }
    return unavailableAppend(cause, publication.possible);
  }

  /** Check for a saved command and renew write authority immediately before publication. */
  private async attempt(
    event: EventEnvelope,
    expectedSequence: number,
    deadline: number,
    expectedSubject?: string,
    expectedGlobalSequence?: number,
    historyChecked?: true,
    signal?: AbortSignal,
    checkAccess?: () => Promise<unknown>,
    publication = { possible: false },
  ): Promise<AppendResult> {
    if (!historyChecked) {
      const rows = this.readStream(event.subject, 1, deadline);
      const previous = await previousAppend(rows, event);
      if (previous) {
        return previous;
      }
    }
    if (this.clock.now() >= deadline) {
      throw new TimeoutError();
    }
    if (event.type === 'conversation.created') {
      // Keep creation as the first event so a new audience always adds a new subject.
      if (expectedSubject === 'conversation-*') {
        const existing = await this.head(event.subject, deadline);
        if (existing !== 0) {
          const previous = await this.previousCreation(event, deadline);
          return previous ?? { status: AppendStatus.Conflict };
        }
      } else if (expectedSequence !== 0) {
        return { status: AppendStatus.Conflict };
      }
    }
    if (checkAccess) {
      // Bind the access check to the publish. A saved change in between refuses the append.
      expectedGlobalSequence ??= await this.head(undefined, deadline);
      try {
        await checkAccess();
      } catch (cause) {
        // Keep an earlier publish with a lost reply uncertain until the caller reconciles it.
        return unavailableAppend(cause, publication.possible);
      }
    }
    // Recheck after awaited reads, immediately before starting a new publish.
    signal?.throwIfAborted();
    if (this.clock.now() >= deadline) {
      throw new TimeoutError();
    }
    return this.publishConditional(event, expectedSequence, deadline, expectedSubject,
      expectedGlobalSequence, historyChecked, publication);
  }

  /** Publish with the expected sequence and reconcile a duplicate before claiming success. */
  private async publishConditional(
    event: EventEnvelope,
    expectedSequence: number,
    deadline: number,
    expectedSubject?: string,
    expectedGlobalSequence?: number,
    historyChecked?: true,
    publication = { possible: false },
  ): Promise<AppendResult> {
    const subject = wireSubject(event.subject);
    const earlierPublication = publication.possible;
    let acknowledged = false;
    try {
      publication.possible = true;
      const ack = await this.client.publish(subject, JSON.stringify(event), {
        msgID: event.id,
        expect: { streamName, lastSubjectSequence: expectedSequence,
          ...(expectedGlobalSequence !== undefined ? { lastSequence: expectedGlobalSequence } : {}),
          ...(expectedSubject ? { lastSubjectSequenceSubject: readSubject(expectedSubject) } : {}) },
        timeout: Math.min(requestMs, deadline - this.clock.now()),
        retries: 1,
      });
      acknowledged = true;
      if (ack.stream !== streamName || !Number.isSafeInteger(ack.seq) || ack.seq <= 0) {
        throw new Error('Invalid append acknowledgement');
      }
      if (ack.duplicate) {
        const stored = await this.readEvent(ack.seq, deadline);
        if (!sameCommand(stored.event, event)) {
          publication.possible = earlierPublication;
          return rejectedAppend(AppendRefusal.DuplicateId, earlierPublication);
        }
        return savedAppend(stored);
      }
      return confirmedAppend(ack.seq);
    } catch (error) {
      if (
        !acknowledged && error instanceof JetStreamApiError &&
        [10071, 10164].includes(error.code)
      ) {
        const fromSequence = historyChecked ? expectedSequence + 1 : 1;
        publication.possible = earlierPublication;
        const rows = this.readStream(event.subject, fromSequence, deadline);
        return recoverAppend(rows, event, expectedSequence, earlierPublication);
      }
      throw error;
    }
  }

  private async previousCreation(event: EventEnvelope, deadline: number) {
    // Check one event for a lost creation reply, even when the category has moved.
    for await (const stored of this.readStream(event.subject, 1, deadline)) {
      if (sameCommand(stored.event, event)) {
        return savedAppend(stored);
      }
      break;
    }
    return undefined;
  }

  /** Read one saved event at its global position without scanning its neighbours. */
  async readEvent(sequence: number, deadline = Infinity): Promise<StoredEvent> {
    const message = await this.readMessage({ seq: sequence }, deadline);
    if (!message || message.seq !== sequence) throw new Error("Event position missing");
    return { sequence: message.seq, event: decodeEvent(message.data, message.subject) };
  }

  /** Read finite entity or category history; fromSequence is an inclusive global position. */
  async *readStream(
    subject: string,
    fromSequence = 1,
    deadline = Infinity,
    includeConversationCloses = false,
    throughSequence = Infinity,
  ): AsyncGenerator<StoredEvent> {
    const wire = conversationReadSubject(subject, includeConversationCloses);
    const head = Math.min(await this.readHead(deadline), throughSequence);
    let sequence = Math.max(1, fromSequence);
    while (sequence <= head) {
      if (this.clock.now() >= deadline) {
        throw new TimeoutError();
      }
      // NATS accepts next_by_subj for MSG.GET, though the SDK types omit it.
      const query = { next_by_subj: wire, seq: sequence };
      const message = await this.readMessage(query, deadline);
      if (!message || message.seq > head) {
        break;
      }
      const event = decodeEvent(message.data, message.subject);
      if (!includeConversationCloses || matchesConversationRead(event, subject)) {
        yield { sequence: message.seq, event };
      }
      sequence = message.seq + 1;
    }
  }

  private readMessage(query: MsgRequest, deadline = Infinity, signal?: AbortSignal) {
    const manager = this.manager;
    function read() {
      return manager.streams.getMessage(streamName, query);
    }
    return retryRead(read, deadline, signal, this.clock);
  }

  private readInfo(deadline = Infinity, signal?: AbortSignal) {
    const manager = this.manager;
    function readStreamInfo() {
      return manager.streams.info(streamName);
    }
    return retryRead(readStreamInfo, deadline, signal, this.clock);
  }

  private async readHead(deadline = Infinity, signal?: AbortSignal) {
    const info = await this.readInfo(deadline, signal);
    return info.state.last_seq;
  }

  /** Read the number of saved subjects without listing subjects or reading events. */
  async subjectCount(deadline = Infinity): Promise<number> {
    const info = await this.readInfo(deadline);
    const count = info.state.num_subjects ?? 0;
    if (!Number.isSafeInteger(count) || count < 0 ||
        (info.state.messages > 0 && count === 0)) {
      throw new Error('Event subject count unavailable');
    }
    return count;
  }

  /** Read from the caller's SQL checkpoint; NATS does not keep a cursor across restarts. */
  async *subscribe(
    fromSequence = 1,
    signal?: AbortSignal,
  ): AsyncGenerator<StoredEvent> {
    signal?.throwIfAborted();
    let sequence = Math.max(1, fromSequence);
    let head = 0;
    try {
      while (!signal?.aborted) {
        if (sequence > head) {
          head = await this.readHead(Infinity, signal);
        }
        if (sequence > head) {
          // Wait only at the live end. Earlier reads have no delay or shared cursor.
          await this.clock.sleep(100);
          continue;
        }
        // Limit how far reads run ahead and keep event order if replies arrive out of order.
        const count = Math.min(64, head - sequence + 1);
        const messages = await this.readBatch(sequence, count, signal);
        for (const message of messages) {
          if (signal?.aborted) {
            return;
          }
          if (!message) {
            throw new Error("Event sequence gap");
          }
          yield {
            sequence: message.seq,
            event: decodeEvent(message.data, message.subject),
          };
          sequence = message.seq + 1;
        }
      }
    } catch (error) {
      if (!signal?.aborted) {
        throw error;
      }
    }
  }

  private async readBatch(sequence: number, count: number, signal?: AbortSignal) {
    const controller = new AbortController();
    const batchSignal = signal
      ? AbortSignal.any([signal, controller.signal])
      : controller.signal;
    const readMessage = this.readMessage.bind(this);
    function readSequence(_value: unknown, offset: number) {
      const query = { seq: sequence + offset };
      return readMessage(query, Infinity, batchSignal);
    }
    const batchLength = { length: count };
    const reads = Array.from(batchLength, readSequence);
    try {
      return await Promise.all(reads);
    } finally {
      // Stop sibling reads after a batch fails; none of their results can be used.
      controller.abort();
    }
  }

  /** Return the latest global position, or latest position for an entity or category. */
  async head(subject?: string, deadline = Infinity,
    includeConversationCloses = false, signal?: AbortSignal): Promise<number> {
    const manager = this.manager;
    if (subject !== undefined) {
      const wire = conversationReadSubject(subject, includeConversationCloses);
      const query = { last_by_subj: wire };
      function readSubjectHead() {
        return manager.streams.getMessage(streamName, query);
      }
      const message = await retryRead(readSubjectHead, deadline, signal, this.clock);
      return message?.seq ?? 0;
    }
    return this.readHead(deadline, signal);
  }
}
