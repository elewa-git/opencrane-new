/** @file Define the invalid command field that the approval route must reject. */

/** Try to act as another requester without changing the member's authenticated session. */
export interface ApprovalCommandPatch {
  /** Include a forged member id only in the test for unexpected input. */
  requesterId?: string;
}
