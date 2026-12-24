import type { StoredEvent } from '@opencrane/event-store/contract';
import type { z } from 'zod';
import type { conversationParticipation } from '../../participation/access.ts';
import type { bindingSchema, publishInput, reviewInput } from './publication.validators.ts';

/** Name the person, audience and source covered by the signed review. */
export type Binding = z.output<typeof bindingSchema>;
/** Use the answer and source selected for review. */
export type ReviewInput = z.output<typeof reviewInput>;
/** Confirm the signed review with the exact text and command ID. */
export type PublishInput = z.output<typeof publishInput>;

type Participation = Awaited<ReturnType<typeof conversationParticipation>>;
type SideChat = Extract<Participation['created'], { contextKind: string }>;

/** Keep both histories so the next attempt only has to read newer events. */
export type Loaded = {
  access: Participation;
  origin: SideChat['origin'];
  parentRows: StoredEvent[];
  childRows: StoredEvent[];
  child: string;
};

/** Keep the checked command with the log position and deadline for this append. */
export type PublicationAttempt = {
  binding: Binding;
  input: PublishInput;
  expectedGlobalSequence: number;
  deadline: number;
};

/** Tell the client which part of a reviewed publication it must reconsider. */
export const PublicationFailure = {
  /** The answer or the audience has changed, or the review has expired. */
  Stale: 'review_stale',
  /** The parent chat no longer accepts answers. */
  Closed: 'parent_closed',
  /** Publishing an answer cannot also publish private files. */
  Files: 'files_unavailable',
} as const;
