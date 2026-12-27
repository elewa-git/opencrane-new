import type { ExecutionMode, TurnBinding } from '@opencrane/conversations-admission/types';
import type { turnContextFor } from './turn-context.ts';

/** Use only the history selected for the admitted turn. */
export type AdmittedTurnInput = NonNullable<Awaited<ReturnType<typeof turnContextFor>>>;

/** Use the thread and execution mode confirmed at the start of this turn. */
export type InitialReplyTurn = TurnBinding & {
  threadId: string;
  executionMode: ExecutionMode;
  assistantId: string;
  model: string;
};
