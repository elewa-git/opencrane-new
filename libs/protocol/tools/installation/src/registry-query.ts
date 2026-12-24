/** @file Restrict registry searches to one name before Server sends it to a public registry. */
import { z } from 'zod';

/** Apply the same length limits to the browser form and Server's trimmed search term. */
export const RegistryNameLength = {
  /** Keep a single character from triggering a public lookup. */
  Minimum: 2,
  /** Stop long input from reaching the registry as a search term. */
  Maximum: 80,
} as const;

const text = z.string();
const visible = text.regex(/^[^\p{Cc}\p{Cf}]+$/u);
const term = visible.trim();
const name = term.min(RegistryNameLength.Minimum);

/** Reject duplicate terms, extra parameters and hidden control characters. */
export const registryQuerySchema = z.strictObject({
  search: name.max(RegistryNameLength.Maximum),
});
