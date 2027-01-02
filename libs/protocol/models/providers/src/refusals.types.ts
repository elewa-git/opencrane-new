/** @file Describe the refusal shown to a user who could not choose a model. */
import type { z } from 'zod';

import type { providerChoiceRefusalSchema } from './refusals.ts';

/** Describe the refusal shown when an administrator cannot select a model. */
export type ProviderChoiceRefusal = z.infer<typeof providerChoiceRefusalSchema>;
