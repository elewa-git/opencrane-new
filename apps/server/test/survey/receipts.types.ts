/** @file Describe the survey and persona replies checked by the HTTP tests. */

/** Identify the saved revision so a retry can check the same result. */
export type RevisionReceipt =
{
  /** Position of the saved change in the event log. */
  position: number;
  /** Revision number within this survey. */
  revision: number;
  /** Stable identifier for reading the saved text. */
  revisionId: string;
};

/** Show the saved text and whether a later change has replaced it. */
export type RevisionDetail = RevisionReceipt & {
  /** Text returned for this particular revision. */
  replacement: string;
  /** True while this revision is still the latest one. */
  current: boolean;
};

/** List revision numbers in the order returned by the server. */
export type RevisionList =
{
  /** Identify each revision on this page. */
  revisions: {
    /** Number assigned when the revision was saved. */
    revision: number;
  }[];
  /** Fetch older revisions before this number, or stop at the end. */
  nextBefore: number | null;
};

/** Pass the position of a saved command to the next conditional write. */
export type PositionReceipt =
{
  /** Position returned by the last successful command. */
  position: number;
};
