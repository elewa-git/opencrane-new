/** @file Describe invitation links, acceptance attempts and their visible states. */

/** Return to the same invitation screen after sign-in. */
export const invitationRoute = 'join';

/** Keep both parts of the invitation address through sign-in. */
export type InvitationLink = {
  /** Identify the account named by the invitation. */
  memberId: string;
  /** Check the invitation sent to that account. */
  invitationId: string
};

/** Reuse a command only while retrying the same trimmed display name. */
export type JoinAttempt = {
  /** Keep the name submitted with this acceptance. */
  displayName: string;
  /** Recover this attempt without accepting the invitation twice. */
  commandId: string
};

/** Choose the invitation controls to show during this visit. */
export const InvitationState = {
  /** Wait for the session check before offering the form. */
  Loading: 'loading',
  /** Keep the invitation address while opening company sign-in. */
  SignIn: 'signin',
  /** Request a fresh sign-in for an older session. */
  FreshSignIn: 'fresh-signin',
  /** Offer the display name field and allow a retry. */
  Ready: 'ready',
  /** Show the confirmed membership when the installation skips setup. */
  Joined: 'joined',
  /** Wait for the saved welcome step after confirmation. */
  Opening: 'opening',
  /** Retry the welcome check without accepting the invitation a second time. */
  EntryFailed: 'entry-failed',
  /** Keep the workspace closed when the next page is refused. */
  AccessDenied: 'access-denied',
  /** Ask the person to switch accounts without revealing the invited address. */
  WrongAccount: 'wrong-account',
  /** Keep the form closed when the browser cannot check the current session. */
  Unavailable: 'unavailable',
} as const;

/** Limit the invitation screen to the states its store can display. */
export type InvitationState = typeof InvitationState[keyof typeof InvitationState];

/** Give specific guidance only for these reasons. Keep other refusals private. */
export const InvitationRefusal = {
  /** The session expired before the person accepted the invitation. */
  NoSession: 'no_session',
  /** The provider needs to confirm this account again. */
  SignInAgain: 'sign_in_again',
  /** The current account does not match the invitation. */
  WrongIdentity: 'wrong_identity',
  /** The current session belongs to a different installation. */
  WrongSilo: 'wrong_silo',
  /** The person needs a new invitation link. */
  ExpiredInvitation: 'expired_invitation',
} as const;
