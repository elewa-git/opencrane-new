/** @file Describe the revision checks and the private page Server asks Recall to record. */

import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import type { listFacts, memorySnapshot } from '@opencrane/memory-history';
import type { MemoryContextState } from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import type { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import type { MemoryReferenceFact } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import type { memoryRights } from '@opencrane/models-decisions-memory/context';

/** Limit metadata reads to the database, the silo, the event stream and its keys. */
export type Options = {
  /** Load references and dependency counts from the rebuilt projection. */
  db: MemoryOptions['db'];
  /** Restrict each query and event read to the same silo. */
  silo: MemoryOptions['silo'];
  /** Compare the projection with the stream that owns the facts. */
  store: MemoryOptions['store'];
  /** Check the keys in the private directory configured for this installation. */
  keyDirectory?: Required<MemoryOptions>['keyDirectory'];
};

/** Use the same scope position and rebuild generation throughout a search. */
export type Snapshot = Awaited<ReturnType<typeof memorySnapshot>>;

/** Check only the revisions that the page can disclose. */
export type Selected = {
  /** Identify the fact selected by the query. */
  memoryId: string;
  /** Require the revision in the original search result. */
  revision: number;
  /** Omit a fact when the reader supplied a refusal reason. */
  reason?: string;
};

/** Bind every query for supporting records to the original search. */
export type Batch = {
  /** Use the caller's connections and key directory. */
  options: Options;
  /** Allow supporting records only from the same owner. */
  scope: Scope;
  /** Reject records added after the page was read. */
  snapshot: Snapshot;
  /** Stop reading when the preparation time runs out. */
  deadline: number;
};

/** Compare the number of saved dependencies with the links returned by the database. */
export type Fact = MemoryReferenceFact & {
  /** Require this many links before assessing the revision. */
  count: number;
  /** Exclude content whose key was erased. */
  erased: boolean;
  /** Exclude facts the owner asked to forget. */
  forgotten: boolean;
};

/** PostgreSQL can return revision and stream positions as decimal text. */
type Position = string | number;

/** A reference check needs the status and owner but no fact text. */
export type FactRow = {
  /** Identify the fact in its scope. */
  memory_id: string;
  /** Identify the exact version supplied by the search. */
  revision: Position;
  /** Match the person or group whose memory is being read. */
  owner_id: string;
  /** Distinguish a personal scope from shared memory. */
  scope_kind: Scope['scopeKind'];
  /** Stop disclosing a fact at this instant, if set. */
  expires_at: string | null;
  /** Check that the stored content is available. */
  content_status: string;
  /** Require a complete set of links for this fact. */
  dependency_count: number;
  /** Never release a fact the owner withdrew. */
  forgotten: boolean;
  /** Ensure this row belongs to the selected snapshot. */
  position: Position;
};

/** Keep the dependency revision separate from the revision that used it. */
export type LinkRow = {
  /** Identify the fact that used the supporting record. */
  memory_id: string;
  /** Identify the revision that used the supporting record. */
  revision: Position;
  /** Follow this link within the selected scope. */
  dependency_id: string;
  /** Check the exact supporting revision originally used. */
  dependency_revision: Position;
};

/** Bind a page of ids, the page size and the last link seen by the reader. */
export type LinkParameter = string | number | string[];

/** Keep the original input and a way to check for later changes to its turn. */
export type RecallEvidence = {
  /** Read the conversation before starting the short permission checks. */
  chat: ChatFacts;
  /** Use the first saved input when the conversation already has one. */
  saved: MemoryContextRecord | undefined;
  /** Link later deliveries to this input, including a newly prepared one. */
  inputGeneration: string;
  /** Include changes that could invalidate the original permission to reply. */
  refresh: () => Promise<ChatFacts>;
};

/** Ask Recall to record exactly the page covered by the signed tool call. */
export type RecallDelivery = {
  /** Recheck the scope and access positions approved for this call. */
  rights: Awaited<ReturnType<typeof memoryRights>>;
  /** Refuse the page if this scope changed during preparation. */
  snapshot: Snapshot;
  /** Include only the facts actually returned by the search. */
  page: Awaited<ReturnType<typeof listFacts>>['page'];
  /** Count the entire encoded reply, including the signed proof. */
  byteCount: number;
  /** Require the original conversation and input until the final check. */
  evidence: RecallEvidence;
  /** Check the returned revisions and their dependencies immediately before delivery. */
  references: ReturnType<typeof memoryReferences>;
};

/** Append only against the state checked for this reply. */
export type RecallPosition = {
  /** Fold the record over the previous input, if one exists. */
  previous: MemoryContextState | undefined;
  /** Refuse a concurrent change to the conversation stream. */
  sequence: number;
  /** Use the same time in milliseconds for expiry checks and the saved record. */
  checkedAt: number;
};

/** Name a revision already supplied to this private input. */
export type Dependency = MemoryContextRecord['additions'][number];

/** Check a proof against the exact input generation and the revision a change would replace. */
export type RecallClaim = {
  /** Refuse proofs saved for an earlier input of the same turn. */
  inputGeneration: string;
  /** Require this returned revision for Correct and Forget. Remember has no target. */
  target?: Dependency;
};
