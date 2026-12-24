/** @file Describe the chat information available to the workspace and its activity panel. */

import type { ChatSession } from '../chat-session';
import type { ToolActivityRecord } from '../turns/chat-state.types';
import type { ReadState } from '../read-state.types';

/** Keep the current conversation available while its saved details load. */
export type ActivitySession = Pick<ChatSession, 'selected' | 'denied' | 'turns' | 'refresh'>;

/** A selected request always has a saved summary, even during its first check. */
export type NativeDetailState =
  | typeof ReadState.Ready
  | typeof ReadState.Loading
  | typeof ReadState.Failed;

/** Identify one opening of a drawer, even if the same record is opened twice. */
export interface ToolDetails
{
  /** Keep the selected action available while its full details load. */
  record: ToolActivityRecord;
}

/** Limit panel decisions to the session and its saved link checks. */
export type PanelSession = Pick<ChatSession,
  'selected' | 'denied' | 'requestedUnavailable' | 'requestedLookupFailed' | 'conversations'
>;

/** Keep the same tab selected when the person switches between a side panel and a drawer. */
export const WorkspaceTab = {
  /** Show the conversation's files and screenshots. */
  Files: 'files',
  /** Show the latest tool action first. */
  Activity: 'activity',
  /** Review saved information available to the selected assistant. */
  Memory: 'memory',
} as const;

/** Limit saved tab selections to the panels available in this workspace. */
export type WorkspaceTab = typeof WorkspaceTab[keyof typeof WorkspaceTab];

/** Preserve a visible message while the browser inserts an earlier page above it. */
export interface TranscriptPosition
{
  /** Remember the height in pixels before the next page arrives. */
  height: number;
  /** Keep the distance in pixels from the top of the transcript. */
  top: number;
  /** Discard the saved position if a different conversation opens. */
  conversationId: string;
}
