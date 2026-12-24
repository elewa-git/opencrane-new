/** @file Explain why a tool change can proceed, needs a fresh check or must stay paused. */

import { PresentationState } from '../../../src/app/core/presentation.types';
import { PublicationChangeState } from './integration-status.types';

/** Explain what is still needed before the reviewed settings can take effect. */
export function publicationMessage(state: PublicationChangeState, initialReview: boolean): string
{
  if (state === PublicationChangeState.Reviewing) {
    return 'Saving the exact tool review…';
  }
  if (state === PublicationChangeState.Publishing || state === PublicationChangeState.Applying) {
    return 'Publishing the reviewed tool list. Calls stay paused until this finishes.';
  }
  if (state === PublicationChangeState.PublicationUnconfirmed) {
    return 'The change outcome is uncertain. Calls stay paused. Check the original change status.';
  }
  if (state === PublicationChangeState.ReviewUnconfirmed) {
    if (!initialReview) {
      return 'The review outcome is unknown. Read the tool details again.';
    }
    return 'The review outcome is unknown. Check the original change before doing anything else.';
  }
  if (state === PublicationChangeState.Conflict) {
    return 'The tool list changed. Review again after a fresh read.';
  }
  if (state === PublicationChangeState.Failed) {
    return "Couldn't check publication progress. Calls stay paused.";
  }
  if (state === PublicationChangeState.Confirmed) {
    return 'The current publication is confirmed.';
  }
  return '';
}

/** Name the server and the current stage of publication. */
export function publicationHeading(state: PublicationChangeState, name: string): string
{
  if (state === PublicationChangeState.Confirmed) {
    return `${name} is ready`;
  }
  if (state === PublicationChangeState.Publishing || state === PublicationChangeState.Applying) {
    return `Publishing ${name}`;
  }
  return name;
}

/** Choose the status display for the latest publication result. */
export function publicationKind(state: PublicationChangeState): PresentationState
{
  if (state === PublicationChangeState.Confirmed) {
    return PresentationState.Confirmed;
  }
  if (state === PublicationChangeState.Reviewing
      || state === PublicationChangeState.Publishing
      || state === PublicationChangeState.Applying) {
    return PresentationState.Applying;
  }
  return PresentationState.Unknown;
}

/** Keep an uncertain outcome visible until its original request can be checked. */
export function publicationStatusMessage(
  state: PublicationChangeState, initialReview: boolean,
): string
{
  if (state === PublicationChangeState.PublicationUnconfirmed
      || state === PublicationChangeState.ReviewUnconfirmed
      || state === PublicationChangeState.Failed) {
    return 'Outcome unknown';
  }
  return publicationMessage(state, initialReview);
}
