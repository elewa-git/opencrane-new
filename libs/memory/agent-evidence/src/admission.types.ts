/** @file Describe the saved turn and rights needed for assistant changes. */
import type { MemoryTool } from '@opencrane/events-memory-recall/server';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { personalMemoryReadiness } from '@opencrane/isolation-workloads-readiness';
import type { readRecallContext } from '@opencrane/memory-recall/delivery';
import type { memoryRights } from '@opencrane/models-decisions-memory/context';
import type { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import type { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';

/** Identify the turn and the Memory input it loaded before the tool call. */
export type Evidence = Awaited<ReturnType<typeof readRecallContext>>;

/** Identify one saved revision within its original scope. */
export type Reference = NonNullable<Evidence['chat']['memoryContext']>['references'][number];

/** Use the parsed Memory tool arguments when the request carries input. */
export type Input = ReturnType<typeof parseMemoryRequest>['input'];

/** Accept only a request to save a new fact. */
export type RememberInput = Extract<NonNullable<Input>, {
  /** Use only the private tool that saves a new fact. */
  operation: typeof MemoryTool.Remember;
}>;

/** Reuse the check for the original grants and their deadline at every confirmation. */
type Rights = Awaited<ReturnType<typeof memoryRights>>;

/** Recheck the grants and the Computer that admitted this request. */
export type ConfirmRights = Rights['confirm'];

/** Keep the first permission check and its time limit together. */
export type RememberLineageAccess = {
  /** Recheck the original grants after reading changes to the conversation. */
  confirmRights: ConfirmRights;
  /** Stop checking when the original time limit expires. */
  deadline: number;
};

/** Keep the original scope history and deadline with the grants for this change. */
export type AgentChangeAdmission = {
  /** Match the saved input to the assistant and turn making the request. */
  evidence: Evidence;
  /** Recheck the original grants after reading changes to the conversation. */
  confirmRights: ConfirmRights;
  /** Stop checking when the original time limit expires. */
  deadline: number;
  /** Extend this scope history before confirming a correction or deletion. */
  preparedRows: StoredEvent[] | undefined;
};

/** Keep the saved turn and the private keys with the access decision that admitted it. */
export type RememberAdmission = {
  /** Match the saved input to the assistant and turn making the request. */
  evidence: Evidence;
  /** Keep the approved scope and access checks for this save. */
  rights: Rights;
  /** Stop checking when the original time limit expires. */
  deadline: number;
  /** Check that the keys for personal facts are still available. */
  readiness: Awaited<ReturnType<typeof personalMemoryReadiness>> | undefined;
  /** Recheck earlier facts that the assistant relied on. */
  memory: Awaited<ReturnType<typeof prepareLoadedMemory>> | undefined;
  /** Reuse the scope history if Server has already loaded it. */
  rows: StoredEvent[] | undefined;
};
