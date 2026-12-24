/** @file Keep delayed redirects and rejected sign-ins separate from normal session checks. */

/** Match only the sign-in pages that need their own focus and navigation rules. */
export const SignInPath = {
  /** Give the person a chance to cancel before leaving for company sign-in. */
  Handoff: '/signin/handoff',
  /** Show a safe explanation when the browser returns after a failed sign-in. */
  Rejected: '/signin/rejected',
} as const;
