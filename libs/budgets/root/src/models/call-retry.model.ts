/** @file Describe the evidence that a repeated model call matches the first attempt. */

/** Carry the digests that must match before a repeated call may reuse its original identifier. */
export type CallRetry = {
  /** Find the first attempt that this call repeats. */
  retryDigest: string;
  /** Refuse the repeat if the request body differs from the first attempt. */
  bodyDigest: string;
  /** Record when the caller's access runs out, when that time is known. */
  accessExpiresAt?: number;
};
