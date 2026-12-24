/** @file Describe the saved facts needed to offer a payer or assistant in the spending editor. */

import type { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { assistantCreatedDataSchema } from '@opencrane/events-agents';
import type { teamCreatedDataSchema } from '@opencrane/events-people-membership';
import type { budgetChoicesQuerySchema } from '@opencrane/protocol-models-budgets';

/** Select the saved facts needed to check a spending choice. */
export const ResourceStream = {
  /** Find a group's original name and identity. */
  Team: 'team',
  /** Read the assistant's owner, kind and current settings. */
  Assistant: 'assistant',
  /** Check whether the assistant's Computer has retired. */
  Computer: 'computer',
} as const;

/** Restrict resource summaries to the three stream types checked by the editor. */
export type ResourceStream = typeof ResourceStream[keyof typeof ResourceStream];

/** Limit the editor to the payer and assistant kinds accepted by the query contract. */
export type ChoiceKind = z.infer<typeof budgetChoicesQuerySchema>['kind'];

/** Carry the same time limit and observed positions across every stream needed by a choice. */
export type ResourceLookup = {
  /** Read the saved facts and the latest position from the same event store. */
  store: EventStore;
  /** Refuse a stream containing a change from another installation. */
  silo: string;
  /** Finish all reads before this point on the caller's monotonic clock. */
  deadline: number;
  /** Record the positions the caller must check before saving a change. */
  positions: Map<string, number>;
};

/** Carry the resource's creation and later changes through one stream summary. */
export type ResourceFacts = {
  /** Keep the original team name and identifier when reading a group. */
  group?: z.infer<typeof teamCreatedDataSchema>;
  /** Keep the owner and name used to check a shared assistant. */
  assistant?: z.infer<typeof assistantCreatedDataSchema>;
  /** Only active assistants may appear in a new choice. */
  active: boolean;
  /** Exclude personal assistants from shared spending limits. */
  personal: boolean;
  /** A retired computer keeps its assistant out of the list. */
  retired: boolean;
};

/** Return only what the administrator needs to recognise and select an eligible resource. */
export type ResourceChoice = {
  /** Use the saved group or assistant identifier for the limit. */
  id: string;
  /** Show the group's name or the assistant's name, falling back to its ID. */
  displayName: string;
  /** Identify the version of this choice the administrator saw. */
  sequence: number;
};
