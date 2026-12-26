/** @file Connect a tool review to its page for access checks and keyboard focus. */

import { PresentationState } from '../../../src/app/core/presentation.types';

/** Show one integration or the changes an administrator must check before publication. */
export const IntegrationView = {
  /** Inspect current installation, connection and access details. */
  Detail: 'detail',
  /** Compare proposed tools with the last reviewed catalogue. */
  Changes: 'changes',
} as const;

/** Choose the detail page or the catalogue comparison for this visit. */
export type IntegrationView = typeof IntegrationView[keyof typeof IntegrationView];

/** Tell an empty register result apart from a failed read and a refusal. */
export const DetailState = {
  /** Wait for the selected integration and policy. */
  Loading: 'loading',
  /** Show the saved register entry and the available policy facts. */
  Ready: PresentationState.Ready,
  /** Retain a dated entry when a refresh fails. */
  Failed: PresentationState.Failed,
  /** Explain when the integration is no longer in the register. */
  NotFound: 'not-found',
  /** Hide the details when the viewer loses permission. */
  Access: 'access',
} as const;

/** Limit the detail page to results of the current register read. */
export type DetailState = typeof DetailState[keyof typeof DetailState];

/** Let the page remove protected content and restore focus after a failed read. */
export type IntegrationDetailEvents = {
  /** Pass the original access refusal to the containing page. */
  accessEnded: (response: Response) => void;
  /** Move focus to the notice that replaced protected details. */
  focusAccessHeading: () => void;
  /** Restore focus after the temporary retry control disappears. */
  focusHeaderRefresh: () => void;
};
