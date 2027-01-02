/** @file Describe a turn’s recorded facts and delivery totals without execution rights. */
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';

/** Identify one revision supplied to the assistant for this turn. */
export type Reference = MemoryContextRecord['additions'][number];

/** Keep the facts and delivery limits recorded for a turn, without a live permission. */
export type MemoryContextState = {
  /** Tie the history to one requester, assistant, Computer, turn and generation. */
  binding: string;
  /** Remember the last accepted action, including a completed turn. */
  status: MemoryContextRecord['action'];
  /** Keep the first revision seen for each fact throughout the turn. */
  references: Reference[];
  /** Reject a page that moves any recorded scope backwards. */
  scopePositions: MemoryContextRecord['scopePositions'];
  /** Count completed Recall deliveries against the limit for this turn. */
  recallCalls: number;
  /** Count the bytes delivered by Recall after the initial load. */
  recallBytes: number;
  /** Refuse a second initial delivery to the same turn. */
  initialLoaded: boolean;
  /** Report the original delivery size separately from Recall. */
  initialBytes: number;
  /** Explain how the recorded action affected the facts for this turn. */
  reason: MemoryContextRecord['reason'];
  /** Keep track of facts omitted from any delivery. */
  hasOmissions: boolean;
  /** Reject conflicting copies of a recorded event with the same id. */
  events: Map<string, string>;
  /** Reject a second delivery with the same call digest. */
  calls: Set<string>;
  /** Reject reuse of a dispatch digest across different calls. */
  dispatches: Set<string>;
  /** Keep replay separate from live permission to execute. */
  executionAvailable: false;
};
