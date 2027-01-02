/** @file Describe the checked grant list and recipient search results used by the model editor. */
import type { z } from 'zod';

import type {
  modelAccessCandidatesResponseSchema, modelAccessResponseSchema,
} from './model-access.ts';

/** Describe a checked reply about access to one model. */
export type ModelAccessResponse = z.infer<typeof modelAccessResponseSchema>;
/** Describe one checked page of possible recipients. */
export type ModelAccessCandidatesResponse = z.infer<typeof modelAccessCandidatesResponseSchema>;
