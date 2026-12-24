/** @file Describe dated actions in the review of a finished tool request. */

/** Show one dated step from a saved approval. */
export interface ApprovalTimeRow {
  /** Name the action recorded at this time. */
  label: string;
  /** Give the time in the same format as the conversation. */
  time: string;
}
