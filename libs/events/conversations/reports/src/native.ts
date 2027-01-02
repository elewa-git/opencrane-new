/** @file Describe refused Codex requests without storing the original arguments. */

/** Identify what the native process requested before the Computer refused it. */
export const NativeRequestKind = {
  /** Run a command in a shell. */
  Shell: 'shell',
  /** Change files in the workspace. */
  FileChange: 'file_change',
  /** Obtain more access for a tool or process. */
  Permissions: 'permissions',
  /** Ask the person for additional input. */
  UserInput: 'user_input',
  /** Record an unrecognised request without copying its method or content. */
  Other: 'other',
} as const;

/** Distinguish a refused action from a request the Computer cannot answer. */
export const NativeRequestOutcome = {
  /** The Computer answered with an explicit refusal. */
  Declined: 'declined',
  /** The Computer has no supported way to handle this request. */
  Unsupported: 'unsupported',
} as const;
