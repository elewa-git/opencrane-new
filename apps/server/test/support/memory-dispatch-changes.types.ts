/** @file Describe the saved fact and permission changes a dispatch test can insert. */

import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Exercise both edits to a loaded fact and the grants needed to read it. */
export const loadedChanges = ['correct', 'forget', 'member_read', 'assistant_read',
  'member_mcp', 'assistant_mcp'] as const;
/** Identify the one change that races this dispatch. */
export type LoadedChange = typeof loadedChanges[number];
/** A normal append returns the saved record. A concurrent seed only confirms completion. */
export type MemoryChangeWriter = (
  subject: string, type: string, data: EventPayload,
) => Promise<EventEnvelope | void>;
