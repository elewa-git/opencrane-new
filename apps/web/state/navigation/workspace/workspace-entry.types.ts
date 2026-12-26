/** @file Give the workspace store and its page the same names for the welcome check. */

/** Choose what the page shows while it waits for a saved destination. */
export const WorkspaceEntry = {
  /** Keep the current address until the server confirms which page to open. */
  Checking: 'checking',
  /** Offer a retry when progress could not be read. */
  Failed: 'failed',
  /** Let the selected page check its own permissions. */
  Open: 'open',
} as const;

/** Restrict the entry signal to the states the page can display. */
export type WorkspaceEntry = typeof WorkspaceEntry[keyof typeof WorkspaceEntry];
