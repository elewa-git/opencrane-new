/** @file Identify the access record that an approved tool call must still be allowed to use. */

/** Keep a saved position with its stream and installation when checking an earlier approval. */
export interface ApprovedPosition
{
  /** Accept changes only from the installation that approved this call. */
  readonly silo: string;
  /** Check this exact tool, credential or grant stream. */
  readonly subject: string;
  /** Start the check after the last event that the approval already considered. */
  readonly position: number;
}
