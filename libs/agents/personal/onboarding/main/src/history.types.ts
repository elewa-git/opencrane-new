/** @file Identify the exact private revision to read when a member resumes onboarding. */

/** Locate an encrypted persona revision without copying the member’s private text. */
export type PersonaReference = {
  /** Select the revision number the member saw. */
  revision: number;
  /** Read the change at this position in the personal stream. */
  sequence: number;
  /** Check that the change at that position is the one the member selected. */
  eventId: string;
  /** Show when this revision was saved. */
  time: string;
  /** Keep the revision with the survey it was built from. */
  generation: number;
};
