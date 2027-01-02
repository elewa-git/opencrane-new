/** @file Identify the checked revision and survey the member is reviewing. */

import type { z } from 'zod';
import type { personaDetailSchema, personaProgressSchema } from './persona.ts';

/** Use the checked summary to decide which revision to load. */
export type PersonaProgress = z.infer<typeof personaProgressSchema>;
/** Use the checked draft to present the member’s private text for review. */
export type PersonaDetail = z.infer<typeof personaDetailSchema>;
