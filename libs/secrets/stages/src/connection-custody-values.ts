/** @file Identify the account and credential format that an approved request may use. */

/** Read the token format established when this personal account was verified. */
const CredentialFormat = {
  /** Read the access token saved by the OAuth sign-in. */
  OAuth: 'oauth',
  /** Read the key supplied directly by the account owner. */
  Bearer: 'bearer',
} as const;

/** Require a personal account even if a company profile has the same name. */
const personalStage = 'personal';

/** Use this stage only to confirm the identity on the submitted account. */
const validationStage = 'validation';

/** Associate a shared account with the organisation and its named custodian. */
const companyStage = 'company';

/** Describe the outcome of an operation on one version of a stored credential. */
export const CustodyStatus = {
  /** The current operation created and recorded a private copy. */
  Staged: 'staged',
  /** The original object still matches the recorded operation and version. */
  Recovered: 'recovered',
  /** The object or its version did not match. Leave the object alone. */
  Conflict: 'conflict',
  /** A lost reply or unavailable store prevents confirmation of the outcome. */
  Uncertain: 'unknown',
  /** This read found no object at the expected name. */
  NotFound: 'not_found',
  /** A fresh read confirmed absence after removal. */
  Deleted: 'deleted',
} as const;

/** A private sign-in attempt has a confirmed object and can be completed. */
export const preparedAttempt = 'prepared';

/** A maintenance page was read. Check completeness before reporting a clean scan. */
export const listedCandidates = 'listed';

/** Select the private data and retirement rules that apply to this read. */
export const ReadPurpose = {
  /** Read an unexpired sign-in attempt before exchanging a code. */
  Attempt: 'attempt',
  /** Read an active credential only while its version remains available. */
  Active: 'active',
  /** Let the revocation worker finish work on a generation marked for removal. */
  Revocation: 'revocation',
} as const;

/** Allow a worker to request only the field it needs from a verified OAuth grant. */
export const OAuthField = {
  /** Send an authorised request to a tool. */
  Access: 'access_token',
  /** Ask the identity provider for a replacement grant. */
  Refresh: 'refresh_token',
} as const;

export { companyStage, CredentialFormat, personalStage, validationStage };
