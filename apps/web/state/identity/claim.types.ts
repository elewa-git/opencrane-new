/** @file Name the stages of the first owner's claim page. */
/**
 * Choose what the first owner sees during this visit. These values stay in the browser.
 * Only the server can grant ownership, even after the member has filled in the form.
 */
export const ClaimState = {
  /** Wait for the current session before showing the one-time code field. */
  Loading: 'loading',
  /** Ask the person to sign in when there is no session or it has expired. */
  SignIn: 'signin',
  /** Offer the claim form to the signed-in person. */
  Ready: 'ready',
  /** Offer setup links after both the HTTP status and the reply confirm ownership. */
  Claimed: 'claimed',
  /** Hide the form when the server cannot confirm the session. */
  Unavailable: 'unavailable',
} as const;

/** Limit the claim page to states the store can display for this visit. */
export type ClaimState = typeof ClaimState[keyof typeof ClaimState];
