/** @file Describe the messages, assistant replies and tool reports shown in chat. */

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
export interface Turn {
  id: string; author: TurnAuthor; text: string; time: string; endedAt?: string;
  endReportedAt?: string;
  state: typeof TurnState[keyof typeof TurnState];
  tools: ToolActivityRecord[];
  files: string[]; budgetStop?: 'budget_exhausted'; screenshotRejected?: true;
  reason?: string; executionMode?: 'restricted' | 'memory_free';
  stopRequested?: true;
}

/** Describe a saved tool action for the transcript or the activity panel. */
export interface ToolActivityRecord {
  id: string;
  label: string;
  detail: string;
  failed: boolean;
  command?: true;
  preview?: string;
  time: string;
  callId?: string;
  nativeRequestId?: string;
  serverName?: string;
  turnId?: string;
  status?: typeof ToolStatus[keyof typeof ToolStatus];
  durationMs?: number;
}
