/** @file Check current access after reading call costs, even when the page fails. */

import type { FastifyInstance } from 'fastify';

import type { AuthConfig } from '@opencrane/auth/config';
import { SpendingRestart } from '@opencrane/models-spending-cursors/calls';
import { loadPage } from '@opencrane/models-spending-pages/calls';
import { spendingCallsQuerySchema } from '@opencrane/protocol-models-spending/queries';
import { spendingCallsResponseSchema } from '@opencrane/protocol-models-spending/responses';

import type { IntegrationOptions } from '../../integrations/routes.ts';
import { spendingHandler } from './report.ts';

/** Serve call costs to organisation owners and administrators. */
const reportPath = '/api/org/spending';

/** Validate the filters and rows for call costs with their own contract. */
const report = {
  query: spendingCallsQuerySchema,
  response: spendingCallsResponseSchema,
  loadPage,
  SpendingRestart,
};

/** Register the organisation route for call costs. */
export function registerSpending(
  app: FastifyInstance, config: AuthConfig, options?: IntegrationOptions,
)
{
  const handle = spendingHandler(config, options, report);
  app.get(reportPath, handle);
}
