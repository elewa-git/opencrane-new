/** @file Exercise the permission routes in Fastify without starting the rest of Server. */

import Fastify from 'fastify';
import { afterAll, expect, it } from 'vitest';
import { z } from 'zod';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { registerModelAccessRoutes } from '@opencrane/admin-permissions/settings';

const reads = [
  '/api/org/models/gpt-6-luna/access',
  '/api/org/models/gpt-6-luna/access/candidates',
  '/api/org/models/gpt-6-luna/access/changes/command',
  '/api/org/integrations/demo/access',
  '/api/org/integrations/demo/access/candidates',
  '/api/org/integrations/demo/access/changes/command',
  '/api/org/egress/domains',
];
const writes = [
  { url: '/api/org/models/gpt-6-luna/access', limit: 2048 },
  { url: '/api/org/integrations/demo/access/changes', limit: 2048 },
  { url: '/api/org/egress/domains', limit: 32768 },
];
const organisation = { expectedOrgId: 'org-acme' };
const config = testAuthConfig(organisation);
const signedIn = sessionCookie(config);
const oldSession = { authTime: 1, exp: 2 };
const expired = sessionCookie(config, oldSession);
const duplicates = { cookie: `${signedIn.cookie}; ${expired.cookie}` };
const refusal = z.strictObject({ status: z.enum(['refused', 'unavailable']) });

const app = Fastify();
registerModelAccessRoutes(app, config);

async function close()
{
  await app.close();
}
afterAll(close);

async function checkSession(method: 'GET' | 'POST', url: string)
{
  for (const headers of [{}, expired])
  {
    const request = { method, url, headers };
    const response = await app.inject(request);
    expect(response.statusCode).toBe(401);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = refusal.parse(response.json());
    expect(body.status).toBe('refused');
  }

  // A usable session reaches the missing service check even with a later expired cookie.
  const request = { method, url, headers: duplicates };
  const response = await app.inject(request);
  expect(response.statusCode).toBe(503);
  expect(response.headers['cache-control']).toBe('no-store');
  const body = refusal.parse(response.json());
  expect(body.status).toBe('unavailable');
}

async function checkRead(url: string)
{
  await checkSession('GET', url);
}

async function checkWrite({ url, limit }: typeof writes[number])
{
  await checkSession('POST', url);

  const headers = { 'content-type': 'text/plain' };
  const payload = 'x'.repeat(limit);
  const request = { method: 'POST' as const, url, headers, payload };
  const accepted = await app.inject(request);
  expect(accepted.statusCode).toBe(401);

  const oversized = { ...request, payload: payload + 'x' };
  const refused = await app.inject(oversized);
  expect(refused.statusCode).toBe(413);
}

it.each(reads)('checks the browser session on GET %s', checkRead);
it.each(writes)('checks the session and body limit on POST $url', checkWrite);
