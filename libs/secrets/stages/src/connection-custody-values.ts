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

export { CredentialFormat, personalStage };
