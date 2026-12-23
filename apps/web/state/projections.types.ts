/** Compare checked progress without requiring the rest of a particular change receipt. */
export interface ProjectionProgress
{
  /** Report whether content includes the saved change. */
  readonly content: string;
  /** Report whether permission checks include the same change. */
  readonly iam: string;
}
