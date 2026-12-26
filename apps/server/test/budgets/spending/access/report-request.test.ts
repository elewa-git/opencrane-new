/** @file Check session and data availability before any spending report reads a page. */

import assert from 'node:assert/strict';

import Fastify from 'fastify';
import { afterAll, it } from 'vitest';

import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { registerCurrentEffects } from '../../../../src/models/spending/current-effects.ts';
import { registerSpending } from '../../../../src/models/spending/spending.ts';
import { registerSpendingEffects } from '../../../../src/models/spending/spending-effects.ts';
import { SpendingExample } from '../examples.ts';
import { refusedReport } from '../refusal.ts';

const config = testAuthConfig({ expectedOrgId: SpendingExample.Organisation });
const app = Fastify();
registerSpending(app, config);
registerSpendingEffects(app, config);
registerCurrentEffects(app, config);

const reports = [
  '/api/org/spending',
  '/api/org/spending/effects',
  '/api/org/spending/current-effects',
] as const;
const cacheHeader = 'cache-control';
const privateReply = 'no-store';

/** Release the router even when a status assertion fails. */
async function closeReports()
{
  await app.close();
}
afterAll(closeReports);

/** A missing session must reveal nothing about the database or the supplied query. */
async function requiresSession(report: typeof reports[number])
{
  const url = report + '?limit=0';
  const response = await app.inject({ url });
  assert.equal(response.statusCode, 401);
  assert.equal(response.headers[cacheHeader], privateReply);
  assert.deepEqual(refusedReport(response), { status: SpendingExample.Refused });
}
it.each(reports)('requires a session before checking services or filters on %s', requiresSession);

/** The signed-in reader gets a safe failure when the store and projection are absent. */
async function requiresData(report: typeof reports[number])
{
  const url = report + '?limit=0';
  const headers = sessionCookie(config);
  const request = { url, headers };
  const response = await app.inject(request);
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers[cacheHeader], privateReply);
  assert.deepEqual(refusedReport(response), { status: SpendingExample.Unavailable });
}
it.each(reports)('requires the data services before parsing filters on %s', requiresData);
