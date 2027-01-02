/** @file Describe the integration rows and receipt time returned to administrators. */

import type { z } from 'zod';
import type { integrationRowSchema, integrationsResponseSchema } from './integrations.ts';

/** Describe a checked row of the organisation register. */
export type IntegrationRow = z.infer<typeof integrationRowSchema>;

/** Pair all permitted register rows with their read time. */
export type IntegrationsResponse = z.infer<typeof integrationsResponseSchema>;
