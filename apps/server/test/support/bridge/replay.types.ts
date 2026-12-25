/** @file Describe the messages compared in Server replay and reconnect tests. */

import type { z } from 'zod';
import type { replayedInput, selectedThread } from './replay.ts';

/** Keep all fields sent for a replayed turn, including unexpected fields. */
export type ReplayedInput = z.output<typeof replayedInput>['input'];

/** Read the model that the Computer actually selected after reconnecting. */
export type SelectedThread = z.output<typeof selectedThread>;

/** Repeat the same report and then change the text to check sequence reuse. */
export interface ReplayedReport
{
  /** Check this report at its saved journal position. */
  sequence: number;
  /** Resume from the preceding acknowledged position. */
  previousSequence: number;
  /** Identify which chat will receive the report. */
  conversationId: string;
  /** Match the turn that produced the report. */
  turnId: string;
  /** Identify the assistant that owns the journal. */
  assistantId: string;
  /** Describe the kind of update sent to Server. */
  type: string;
  /** Match repeated text to the same assistant reply. */
  messageId: string;
  /** Compare the exact words saved for this sequence. */
  text: string;
}
