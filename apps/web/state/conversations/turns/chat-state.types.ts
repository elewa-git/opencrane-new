/** @file Describe the messages, assistant replies and tool reports shown in chat. */

import type { SessionExecutionMode } from '../session-mode.types.ts';

/** Distinguish the progress of a reply from the status of an individual tool. */
export const TurnState = {
  /** The assistant can still supply more output. */
  Working: 'working',
  /** A stop has been requested but the assistant has yet to confirm it. */
  Stopping: 'stopping',
  /** The reply is complete. */
  Done: 'done',
  /** The turn ended with a recorded failure. */
  Failed: 'failed',
  /** The assistant confirmed a stop. */
  Stopped: 'stopped',
  /** The assistant can no longer supply the earlier output. */
  Lost: 'lost',
} as const;

/** Label an individual tool report independently of the assistant’s reply. */
export const ToolStatus = {
  /** A tool has started without a final report. */
  Running: 'running',
  /** The tool reported a successful completion. */
  Completed: 'completed',
  /** The tool reported a failure. */
  Failed: 'failed',
  /** The tool finished without a more specific result. */
  Finished: 'finished',
  /** The turn ended before a final tool report arrived. */
  Unconfirmed: 'unconfirmed',
} as const;

/** Use a neutral label when a tool finishes without reporting success or failure. */
export type FinishedToolStatus =
  | typeof ToolStatus.Completed
  | typeof ToolStatus.Failed
  | typeof ToolStatus.Finished;

/** Name a call whose recorded report omits the original tool name. */
export const unnamedTool = 'Tool call';

/** Describe the speaker relative to the member reading this transcript. */
export const TurnAuthor = {
  /** A message or upload from the current member. */
  You: 'you',
  /** A message or upload from a different member. */
  Participant: 'person',
  /** A reply from the assistant. */
  Assistant: 'agent',
} as const;

/** Keep displayed roles separate from the saved user and assistant identifiers. */
export type TurnAuthor = typeof TurnAuthor[keyof typeof TurnAuthor];

/** Collect a message or reply with its visible files, tools and latest status. */
export interface Turn
{
  /** Match the displayed turn to the saved message. */
  id: string;
  /** Choose the speaker label relative to the member reading the chat. */
  author: TurnAuthor;
  /** Display the original message or the assistant text received so far. */
  text: string;
  /** Show when this message was recorded. */
  time: string;
  /** End the elapsed time at the first confirmed stop or final reply. */
  endedAt?: string;
  /** Keep the final report time when an earlier budget stop ended the turn. */
  endReportedAt?: string;
  /** Distinguish partial text from a completed, interrupted or failed reply. */
  state: typeof TurnState[keyof typeof TurnState];
  /** Show actions attributed to this reply in their recorded order. */
  tools: ToolActivityRecord[];
  /** Link the files attached to the message. */
  files: string[];
  /** Offer budget recovery when spending stopped the reply. */
  budgetStop?: 'budget_exhausted';
  /** Explain why the assistant did not receive a submitted screenshot. */
  screenshotRejected?: true;
  /** Describe a refusal or failure when the report includes a reason. */
  reason?: string;
  /** Apply the same Memory restrictions as the saved session. */
  executionMode?: SessionExecutionMode;
  /** Preserve a stop request until the assistant confirms the outcome. */
  stopRequested?: true;
}

/** Describe a saved tool action for the transcript or the activity panel. */
export interface ToolActivityRecord
{
  /** Select the same activity when the transcript refreshes. */
  id: string;
  /** Name the tool operation for the member. */
  label: string;
  /** Explain the action or result in the activity panel. */
  detail: string;
  /** Retain the failure indication even when the report has no status. */
  failed: boolean;
  /** Mark actions that ran a command on the computer. */
  command?: true;
  /** Show a short extract when the report includes one. */
  preview?: string;
  /** Display the time of the report. */
  time: string;
  /** Find further details for a tool call. */
  callId?: string;
  /** Match the computer's request when the tool ran there. */
  nativeRequestId?: string;
  /** Identify the server responsible for this tool. */
  serverName?: string;
  /** Associate the report with the assistant reply that requested it. */
  turnId?: string;
  /** Keep a tool's progress separate from the state of its parent reply. */
  status?: typeof ToolStatus[keyof typeof ToolStatus];
  /** Show the reported elapsed time in milliseconds. */
  durationMs?: number;
}
