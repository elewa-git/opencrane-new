/** @file Link checked commands and visible messages to one member's saved conversation choices. */
import type { z } from 'zod';

import type {
  conversationArchiveSetDataSchema,
} from '@opencrane/events-conversations-membership/preferences';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type {
  DirectAction,
  chatStateCommandSchema,
} from '@opencrane/protocol-conversations-list/preferences';

type ArchiveEvent = z.output<typeof conversationArchiveSetDataSchema>;

/** Bind both choices to the member and conversation for exactly one period of participation. */
export type PreferenceJoin = Pick<ArchiveEvent, 'conversationId' | 'memberId' | 'joinEventId'>;

/** Use the fields checked by the command validator for an archive choice or read position. */
export type PreferenceCommand = z.output<typeof chatStateCommandSchema>;

/** Require a message position and event ID when checking a read request. */
export type ReadCommand = Extract<PreferenceCommand, {
  /** Choose only the read fields from the two validated preference commands. */
  action: typeof DirectAction.Read;
}>;

/** Keep the last archive decision and its event position together. */
export type ArchiveChoice = {
  /** Hide this conversation from the active list when true. */
  archived: boolean;
  /** Locate the current choice or zero before the first archive decision. */
  position: number;
};

/** Identify the saved command to check on a retry and the most recent choice for each join. */
export type PreferenceSummary = {
  /** Find the saved position by member command ID. */
  commands: Map<string, number>;
  /** Look up the choice by conversation and join ID. */
  archives: Map<string, ArchiveChoice>;
};

/** Read enough of a displayed event to apply the same visibility check as conversation history. */
export type VisiblePreferenceRow = {
  /** Match the event ID submitted by the member. */
  event_id: string;
  /** Identify events hidden after a conversation closes. */
  type: string;
  /** Carry the saved event fields used to check visibility. */
  data: EventEnvelope['data'];
  /** Record where the conversation closed, or null while it remains open. */
  closed_position: string | null;
};
