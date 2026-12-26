/** @file Pin the wire values shared by personal account setup, consent and dispatch tests. */

/** Keep the remote account review independent of the policy stored by Server. */
export const AccountReview = {
  /** The tool server uses each member’s own account. */
  Personal: 'personal',
  /** Call an identity tool that returns the current account without changing it. */
  Identity: 'who_am_i',
  /** Keep other tools unavailable while the identity check is under review. */
  Block: 'block',
  /** Permit a reviewed read. */
  Allow: 'allow',
  /** Connect to a separately hosted tool server. */
  Remote: 'remote',
} as const;

/** Identify the operations that bind a credential to its owner and a specific profile. */
export const AccountCommand = {
  /** Save a key in a new personal profile. */
  Create: 'create',
  /** Replace the key on an existing profile. */
  Rotate: 'rotate',
  /** Choose a saved profile for future calls. */
  Select: 'select',
  /** Refer to the member’s own profile. */
  Profile: 'personal',
} as const;

const staged = 'staged';

/** Keep the temporary credential separate from the profile saved after verification. */
export const stagedKey = {
  /** The test store has accepted the key and assigned a private reference. */
  status: staged,
  /** Return only metadata so the service must request the key when the call is approved. */
  identity: { reference: 'fixture', uid: 'fixture', resourceVersion: '1' },
} as const;

/** Distinguish an incomplete installation from a member’s decision to withhold consent. */
export const AccountHint = {
  /** An administrator must complete setup before the member can connect. */
  Setup: 'setup_required',
  /** The member has not authorised this assistant. */
  Withheld: 'assistant_not_allowed',
  /** The tool is unavailable even though the profile can still be managed. */
  Unavailable: 'unavailable',
  /** The member must link an account before use. */
  NeedsAccount: 'needs_account',
} as const;

/** Allow the same minute to append each verified account change. */
export const keySaveWindowMs = 60_000;
