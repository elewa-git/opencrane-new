/** @file Keep the selected answer, audience and proof together for a reviewed publication. */
import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { staleChildReview } from '@opencrane/protocol-conversations-children';
import type { conversationParticipation } from '@opencrane/conversations-participation/access';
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
  /** Keep the requester’s checked access to the side conversation. */
  access: Participation;
  /** Identify the parent conversation and the message that started this side chat. */
  origin: SideChat['origin'];
  /** Check whether an earlier attempt already shared this answer with the parent. */
  parentRows: StoredEvent[];
  /** Verify that the reviewed answer is still available in the side chat. */
  childRows: StoredEvent[];
  /** Identify the side conversation whose answer will be shared. */
  child: string;
};

/** Keep the checked command with the log position and deadline for this append. */
export type PublicationAttempt = {
  /** Tie the reviewed text and audience to the signed choices. */
  binding: Binding;
  /** Use the command ID and answer that the requester confirmed. */
  input: PublishInput;
  /** Retry if the event log changes between the last read and the append. */
  expectedGlobalSequence: number;
  /** Finish the access check and append before this deadline. */
  deadline: number;
};

/** Tell the client which part of a reviewed publication it must reconsider. */
export const PublicationFailure = {
  /** The answer or the audience has changed, or the review has expired. */
  Stale: staleChildReview,
  /** The parent chat no longer accepts answers. */
  Closed: 'parent_closed',
  /** Publishing an answer cannot also publish private files. */
  Files: 'files_unavailable',
} as const;
