/** @file Identify private turns and the computer connection responsible for clearing their output. */
import type { WebSocket } from 'ws';

import type { Binding } from '@opencrane/authz/client';
import type { turnCommand } from '@opencrane/computers-lifecycle/turns';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import type { memoryChanges } from '@opencrane/memory-turn-privacy/watch-revisions';

/** Use the checked turn that the computer received after admission. */
export type Admitted = NonNullable<Awaited<ReturnType<typeof turnCommand>>>;

/** Identify the start report that was received on this connection. */
export type Report = {
  /** Only a turn start can replace a pending report. */
  type: string;
  /** Locate the conversation that owns this report. */
  conversationId: string;
  /** Distinguish a turn from its replacement. */
  turnId: string;
  /** Ignore an acceptance that an even newer report has overtaken. */
  sequence: number;
  /** Identify the running thread when the computer supplies one. */
  threadId?: string | undefined;
};

/** Supply the same event store and permission checks as the chat connection. */
export type Options = {
  /** Reject memory records from another installation. */
  silo: string;
  /** Read the saved preparation, withdrawal and computer generation. */
  store: EventStore;
  /** Ask the permission service about changes to a loaded fact when configured. */
  binding?: Binding;
};

/** Match a private turn to the assistant's current computer. */
export type Computer = {
  /** Identify the assistant whose computer stream the bridge reads. */
  assistantId: string;
  /** Refuse a replacement computer on the old connection. */
  computerId: string;
};

/** Follow one private turn until the computer confirms buffer clearance. */
export type TrackedTurn = {
  /** Identify the turn and thread accepted on this socket. */
  turn: Admitted;
  /** Do not stop a later generation of the same computer. */
  generation: number;
  /** Accept a clearance receipt only after a checked Stop or withdrawal. */
  cleared: boolean;
  /** Check whether a fact used by this particular turn has changed. */
  detect: ReturnType<typeof memoryChanges>;
};

/** Keep the current socket and its tracked replies together during a withdrawal check. */
export type TurnConnection = {
  /** Read saved facts and permissions in the same silo as the chat. */
  options: Options;
  /** Check the assistant and computer that own the reply. */
  computer: Computer;
  /** Deliver Stop on the original connection only. */
  socket: WebSocket;
  /** Clear only the private browser output identified by the saved preparation. */
  clearOutput: (binding: MemoryContextRecord) => void;
  /** Keep concurrent turns separate, first by conversation and then by turn. */
  turns: Map<string, Map<string, TrackedTurn>>;
};
