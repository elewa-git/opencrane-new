/** @file Describe the status shared by checked service replies. */

import type { z } from 'zod';
import type { sharedStateKindSchema } from './shared-state.ts';

/** Identify the saved status Web may display with a server reply. */
export type SharedStateKind = z.infer<typeof sharedStateKindSchema>;
