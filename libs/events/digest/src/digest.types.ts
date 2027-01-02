/** @file Describe the top-level values a command or receipt can pass to the JSON digest. */

/**
 * Accept a JSON scalar or a container, including arrays and typed command records.
 * Callers check their own fields. Keep JavaScript's treatment of omitted nested fields.
 */
export type JsonDigestInput = string | number | boolean | null | object;
