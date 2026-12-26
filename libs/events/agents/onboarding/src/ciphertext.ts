/** @file Reject malformed encrypted answers before checking the survey record. */
import { z } from 'zod';

// Encrypted text is standard base64 (RFC 4648, "=" padded), never plaintext.
// A sentence fails outright (spaces, commas), base64url is refused so a
// hyphenated or underscored phrase cannot pass, and the minimum length refuses
// a short word. This is a shape check, not proof of encryption: one long plain
// word whose length is a multiple of 4 would pass. It catches accidents, not
// disguise; the real protection is that only the server encrypts and writes
// these events.
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Check the base64 shape before the survey or persona reader checks the encrypted bytes. */
export const ciphertextSchema = z
  .string()
  .min(16, 'ciphertext must be real encrypted output (base64), not a placeholder or plaintext value')
  .regex(BASE64_PATTERN, 'ciphertext must be standard base64 with correct padding and no whitespace');
