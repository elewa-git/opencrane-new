/** @file Describe the turns, threads and claims kept for one Computer. */
import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type {
  computerTurnClosedDataSchema as closeDetails,
} from '@opencrane/events-computers-turns';
import type { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';

import type { ComputerControl } from './computer-control.model.ts';

type ExecutionMode = typeof TurnExecutionMode[keyof typeof TurnExecutionMode];

/** Retain enough of a saved turn to check access and prevent duplicate starts or closes. */
export type TurnSummary = {
  /** Remember a start even when its close arrived first. */
  hasStart: boolean;
  /** Use only the first recorded end of a turn, if present. */
  firstClose: {
    /** Position of the first close record. */
    sequence: number;
    /** Final outcome of this turn. */
    status: z.infer<typeof closeDetails>['status'];
    /** Match the budget stop that interrupted this turn, when present. */
    budgetStopId?: string | undefined;
  } | undefined;
  /** Keep the original start while the turn remains active. */
  firstStart?: StoredEvent;
  /** Preserve the most recent private execution restriction. */
  lastStartExecutionMode?: ExecutionMode | undefined;
  /** Recognise repeated starts for the same caller and command. */
  startCommandKeys?: Set<string>;
};

/** Keep up to two distinct values per check so a change of owner or turn is visible. */
export type ThreadSummary = {
  /** Identify the member and conversation that used this thread. */
  owners: Set<string>;
  /** Identify turns that have used the thread. */
  startedTurnIds: Set<string>;
  /** Identify turns that required restricted execution. */
  restrictedTurnIds: Set<string>;
};

/** Rebuild the access facts for a single Computer from its saved events. */
export type ComputerSummary = {
  /** Keep the current takeover if a member has requested control. */
  control?: ComputerControl;
  /** Latest lifecycle change, excluding turn activity. */
  lifecycle: StoredEvent | undefined;
  /** Most recent claim linking the Computer and assistant. */
  claim: StoredEvent | undefined;
  /** Most recent claim or resumption used to check a connection pass. */
  grant: StoredEvent | undefined;
  /** Look up the first start and close of each turn. */
  turns: Map<string, TurnSummary>;
  /** Detect incompatible use of a thread across turns. */
  threads: Map<string, ThreadSummary>;
  /** Count distinct pending starts when estimating memory use. */
  startCommandCount: number;
};
