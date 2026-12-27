/** @file Distinguish progress on a review from the result of publishing it. */

import { toolPublicationStatusSchema } from '@opencrane/protocol-tools-publication';
import { PresentationState } from '../../../src/app/core/presentation.types';

const [ready, pending, disabled] = toolPublicationStatusSchema.options;

/** Check what Server has confirmed about the latest publication. */
export const PublicationResult = {
  /** Server confirmed the publication and returned the matching evidence. */
  Ready: ready.shape.status.value,
  /** Wait for the reviewed tools to become available. */
  Applying: pending.shape.status.enum.applying,
  /** Check the original change before assuming publication succeeded. */
  Unknown: pending.shape.status.enum.unknown,
  /** Calls remain paused until an administrator finishes the review. */
  Disabled: disabled.shape.status.value,
} as const;

/** Track review and publication separately so a lost reply never confirms a change. */
export const PublicationChangeState = {
  /** Check the saved publication before enabling any actions. */
  Loading: 'loading',
  /** Offer the review for a tool list that is not active. */
  Disabled: PublicationResult.Disabled,
  /** Wait for the server to save the reviewed tool list. */
  Reviewing: 'reviewing',
  /** Submit the publication request for the saved review. */
  Publishing: 'publishing',
  /** Server accepted the publication and is applying the change. */
  Applying: PublicationResult.Applying,
  /** Check the original review when its reply went missing. */
  ReviewUnconfirmed: 'unknown-review',
  /** Check the original publication when its reply went missing. */
  PublicationUnconfirmed: 'unknown-publication',
  /** Require another review because the saved tool list changed. */
  Conflict: 'conflict',
  /** Show that publication progress could not be read. */
  Failed: PresentationState.Failed,
  /** Allow the page to report a confirmed publication. */
  Confirmed: PresentationState.Confirmed,
} as const;

/** Keep one current stage while the administrator reviews or publishes tools. */
export type PublicationChangeState =
  typeof PublicationChangeState[keyof typeof PublicationChangeState];
