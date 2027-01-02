/** @file Identify tool requests in diagnostics without recording private inputs. */

/** Identify which browser operation failed. */
export const ToolRequest = {
  /** Read the saved settings before offering an edit. */
  Load: 'load',
  /** Submit one change to the server. */
  Save: 'save',
  /** Check the original command after a missing reply. */
  CheckResult: 'status',
} as const;

/** Limit operation names to those used by tool requests. */
export type ToolRequest = typeof ToolRequest[keyof typeof ToolRequest];
