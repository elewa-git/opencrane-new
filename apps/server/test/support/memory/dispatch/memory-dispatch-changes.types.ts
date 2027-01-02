/** @file Describe the saved fact and permission changes a dispatch test can insert. */

import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Select the event to save while dispatch is checking previously loaded facts. */
export const LoadedChange = {
  /** Replace the saved fact with another revision. */
  Correct: 'correct',
  /** Remove the saved fact. */
  Forget: 'forget',
  /** Remove the member's access to the facts. */
  MemberRead: 'member_read',
  /** Remove the assistant's access to the facts. */
  AssistantRead: 'assistant_read',
  /** Remove the member's access to the Memory server. */
  MemberMcp: 'member_mcp',
  /** Remove the assistant's access to the Memory server. */
  AssistantMcp: 'assistant_mcp',
} as const;

/** Exercise both edits to a loaded fact and the grants needed to read it. */
export const loadedChanges = Object.values(LoadedChange);
/** Identify the one change that races this dispatch. */
export type LoadedChange = typeof loadedChanges[number];
/** A normal append returns the saved record. A concurrent seed only confirms completion. */
export type MemoryChangeWriter = (
  subject: string, type: string, data: EventPayload,
) => Promise<EventEnvelope | void>;
