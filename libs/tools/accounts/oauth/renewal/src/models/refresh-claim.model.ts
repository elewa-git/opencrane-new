/** @file Describe the claim that lets one worker renew an account. */

/** Mark a claim that the event log has confirmed. */
export const claimConfirmed = 'claimed';

/** Identify the saved claim and the only worker that may send the renewal. */
export type LiveClaim = {
  /** Show that the claim was saved and confirmed. */
  status: typeof claimConfirmed;
  /** Match the saved claim event. */
  claimId: string;
  /** Position of the claim. Any later change to the account makes it stale. */
  sequence: number;
  /** Worker created for this attempt. A restart creates another, which has no claim. */
  workerId: string;
};

/** A copied receipt may contain only some fields. Only the original object has authority. */
export type ClaimCandidate = Partial<LiveClaim>;
