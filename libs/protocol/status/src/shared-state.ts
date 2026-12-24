/** @file Check the status of a service before Web displays its explanation. */

import { z } from 'zod';

/** Choose the status that accompanies the label and explanation for a saved check. */
export const sharedStateKindSchema = z.enum([
  'not_configured', 'draft', 'checking', 'needs_input', 'ready',
  'failed', 'unknown', 'access_changed', 'disabled',
]);

/** Identify the saved status Web may display with a server reply. */
export type SharedStateKind = z.infer<typeof sharedStateKindSchema>;
