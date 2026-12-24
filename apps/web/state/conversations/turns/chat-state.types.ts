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
  state: 'working' | 'stopping' | 'done' | 'failed' | 'stopped' | 'lost';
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
  status?: 'running' | 'completed' | 'failed' | 'finished' | 'unconfirmed';
  durationMs?: number;
}
