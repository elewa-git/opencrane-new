/** @file Identify the encrypted fields that replay checks without opening a private key. */

/** Supply the saved survey bytes and their digest for verification. */
export type EncryptedSurveyStep = {
  /** Carry the encrypted answer as base64, including the nonce and authentication tag. */
  ciphertext: string;
  /** Identify the encrypted bytes before base64 encoding. */
  ciphertextDigest: string;
};

/** Read the encrypted fields common to a persona revision and a welcome answer. */
export type EncryptedPersonalAnswer = {
  /** Carry the encrypted persona or answer as base64. */
  encrypted: string;
  /** Identify the encrypted bytes before base64 encoding. */
  encryptedDigest: string;
};
