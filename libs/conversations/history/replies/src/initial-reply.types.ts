/** @file Describe an admitted turn and the history selected for its first reply. */
import type { ExecutionMode, TurnBinding } from '@opencrane/conversations-admission/types';
import type { turnContextFor } from './turn-context.ts';

/** Use only the history selected for the admitted turn. */
export type AdmittedTurnInput = NonNullable<Awaited<ReturnType<typeof turnContextFor>>>;

/** Use the thread and execution mode confirmed at the start of this turn. */
export type InitialReplyTurn = TurnBinding & {
  /** Name the thread that must receive the reply. */
  threadId: string;
  /** Name the mode confirmed when the turn started. */
  executionMode: ExecutionMode;
  /** Identify the assistant that will answer. */
  assistantId: string;
  /** Name the model that the signed pass allows. */
  model: string;
};
