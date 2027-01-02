/** @file Tell Server whether the requested change has already been saved. */

/** Identify the access check the writer needs before it returns or saves a result. */
export const ChatWriteAction = {
  /** Confirm the member may recover a result that matches the saved command. */
  Retry: 'retry',
  /** Confirm access to make a new change, including the proposed audience. */
  Append: 'append',
} as const;
