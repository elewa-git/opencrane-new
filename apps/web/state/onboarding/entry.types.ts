/** Distinguish a checked destination from the three ways setup can stop. */
export const EntryKind = {
  /** Open the local address that matches the saved welcome step. */
  Destination: 'destination',
  /** Keep the current page when this installation skips setup. */
  Disabled: 'disabled',
  /** Ask the person to sign in again. */
  SignedOut: 'signed-out',
  /** Keep the person out of a page they cannot open. */
  Denied: 'denied',
} as const;

/** Only an accepted destination has a path to open. */
export type EntryResult =
  | { kind: typeof EntryKind.Destination; path: string }
  | { kind: typeof EntryKind.Disabled }
  | { kind: typeof EntryKind.SignedOut }
  | { kind: typeof EntryKind.Denied };

/** Identify the page that requested the next step without recording a private URL. */
export const EntryPage = {
  /** Check a returning session on the sign-in page. */
  SignIn: 'sign-in',
  /** Open the account after accepting an invitation. */
  Invitation: 'invitation',
  /** Check a link that would open the workspace directly. */
  Workspace: 'workspace',
} as const;

/** Restrict diagnostics to the three callers of the welcome check. */
export type EntryPage = typeof EntryPage[keyof typeof EntryPage];
