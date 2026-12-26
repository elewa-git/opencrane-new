/** @file Reject malformed encrypted answers before checking the survey record. */
import { z } from 'zod';

// Check the standard padded base64 shape before decoding a saved answer.
// This catches many plaintext mistakes. The writer still has to encrypt the text.
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const text = z.string();
const minimumCiphertextCharacters = 16;
const shortCiphertext =
  'ciphertext must be real encrypted output (base64), not a placeholder or plaintext value';
const invalidEncoding =
  'ciphertext must be standard base64 with correct padding and no whitespace';
const encryptedOutput = text.min(minimumCiphertextCharacters, shortCiphertext);

/** Check the base64 shape before the survey or persona reader checks the encrypted bytes. */
export const ciphertextSchema = encryptedOutput.regex(BASE64_PATTERN, invalidEncoding);
