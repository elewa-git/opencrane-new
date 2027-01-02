/** @file Show administrators each saved report, including earlier reports for one permit. */

import type { FastifyInstance } from 'fastify';

import type { AuthConfig } from '@opencrane/auth/config';
import { SpendingRestart } from '@opencrane/models-spending-cursors/effects';
import { loadPage } from '@opencrane/models-spending-pages/effects';
import { spendingEffectsQuerySchema } from '@opencrane/protocol-models-spending/queries';
import { spendingEffectsResponseSchema } from '@opencrane/protocol-models-spending/responses';

import type { IntegrationOptions } from '../../integrations/routes.ts';
import { spendingHandler } from './report.ts';

/** Serve saved changes to charges to organisation owners and administrators. */
const reportPath = '/api/org/spending/effects';

/** Validate the filters and rows for saved changes to charges with their own contract. */
const report = {
  query: spendingEffectsQuerySchema,
  response: spendingEffectsResponseSchema,
  loadPage,
  SpendingRestart,
};

/** Register the organisation route for the history of saved effects. */
export function registerSpendingEffects(
  app: FastifyInstance, config: AuthConfig, options?: IntegrationOptions,
)
{
  const handle = spendingHandler(config, options, report);
  app.get(reportPath, handle);
}
