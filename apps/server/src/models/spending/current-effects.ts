/** @file Show current charges and conflicts after checking the reader’s latest spending access. */

import type { FastifyInstance } from 'fastify';

import type { AuthConfig } from '@opencrane/auth/config';
import { SpendingRestart } from '@opencrane/models-spending-cursors/current';
import { loadPage } from '@opencrane/models-spending-pages/current';
import { currentEffectsQuerySchema } from '@opencrane/protocol-models-spending/queries';
import { currentEffectsResponseSchema } from '@opencrane/protocol-models-spending/responses';

import type { IntegrationOptions } from '../../integrations/routes.ts';
import { spendingHandler } from './report.ts';

/** Serve current charges to organisation owners and administrators. */
const reportPath = '/api/org/spending/current-effects';

/** Validate the filters and rows for current charges with their own contract. */
const report = {
  query: currentEffectsQuerySchema,
  response: currentEffectsResponseSchema,
  loadPage,
  SpendingRestart,
};

/** Register the organisation route for the latest charges. */
export function registerCurrentEffects(
  app: FastifyInstance, config: AuthConfig, options?: IntegrationOptions,
)
{
  const handle = spendingHandler(config, options, report);
  app.get(reportPath, handle);
}
