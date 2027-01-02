/** @file Identify the independent reads used for the first publication of a tool server. */

/** Select the saved information needed before an administrator confirms publication. */
export const ReviewPart = {
  /** Read who will have access to the tools. */
  Access: 'access',
  /** Read the connection and account details supplied for review. */
  Facts: 'facts',
} as const;

/** Distinguish an incomplete audience from missing connection details. */
export type ReviewPart = typeof ReviewPart[keyof typeof ReviewPart];
