/** @file Check that signing out never redirects to or logs an unsafe provider address. */

import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';

import { buildLogoutUrl } from '@opencrane/auth/oidc-client';
import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { buildServer } from '../../../src/server.ts';

/** Override only the provider response so the real session still authorises logout. */
async function logoutProvider()
{
  const provider = await vi.importActual<typeof import('@opencrane/auth/oidc-client')>(
    '@opencrane/auth/oidc-client');
  return { ...provider, buildLogoutUrl: vi.fn<typeof provider.buildLogoutUrl>() };
}

vi.mock('@opencrane/auth/oidc-client', logoutProvider);

const authConfig = testAuthConfig({ expectedOrgId: 'org' });
const warningLevel = 40;
const localSignOut = 'Your identity provider session could not be ended.';
const refusedProtocol = 'is not an http(s) address';
const sessionLifetimeSeconds = 300;
const millisecondsPerSecond = 1_000;
const logFields = z.object({ level: z.number(), msg: z.optional(z.string()) });
// Retain every field to catch an address leaked outside the log message.
const logLine = logFields.catchall(z.json());
type LogLine = z.infer<typeof logLine>;
type InjectResponse = Awaited<ReturnType<FastifyInstance['inject']>>;

/** Present a valid session cookie and the expected origin to the real route. */
function logoutRequest()
{
  const now = Math.floor(Date.now() / millisecondsPerSecond);
  const session = {
    sub: 'user',
    orgId: 'org',
    roles: [],
    authTime: 1,
    exp: now + sessionLifetimeSeconds,
    idToken: 'test-id-token',
  };
  const cookie = encodeSession(authConfig, session);
  const cookies = { [authConfig.cookieName]: cookie };
  const origin = new URL(authConfig.redirectUri).origin;
  const headers = { origin };
  return { method: 'POST' as const, url: '/auth/logout', headers, cookies };
}

/** Find the cookie that ends the existing session. */
function isSessionCookie(cookie: InjectResponse['cookies'][number]): boolean
{
  return cookie.name === authConfig.cookieName;
}

/** Validate the log format before comparing warning levels and messages. */
function parseLog(line: string): LogLine
{
  return logLine.parse(JSON.parse(line));
}

/** Identify any warning, even if it has no message. */
function isWarning(line: LogLine): boolean
{
  return line.level === warningLevel;
}

/** Require a warning that explains why the redirect was refused. */
function warnedAboutProtocol(line: LogLine): boolean
{
  return isWarning(line) && line.msg?.includes(refusedProtocol) === true;
}

let app: FastifyInstance | undefined;

/** Close the test application and restore the configured log level. */
async function close()
{
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
}

/** Run a real logout and capture its structured logs in memory. */
async function signOut(address: string | null)
{
  const logoutUrl = vi.mocked(buildLogoutUrl);
  logoutUrl.mockResolvedValue(address);
  vi.stubEnv('LOG_LEVEL', 'info');
  const chunks: string[] = [];

  /** Keep fragments until the response finishes so each line can be parsed in full. */
  function writeLog(message: string): void
  {
    chunks.push(message);
  }

  const options = { logDestination: { write: writeLog } };
  app = buildServer(authConfig, options);
  const request = logoutRequest();
  const response = await app.inject(request);
  const text = chunks.join('');
  const rows = text.split('\n');
  const lines = rows.filter(Boolean);
  const logs = lines.map(parseLog);
  return { response, logs };
}

/** Accept HTTPS and local providers, and handle missing endpoints without a warning. */
async function acceptsProvider(_name: string, address: string | null)
{
  const { response, logs } = await signOut(address);
  assert.equal(response.statusCode, address ? 303 : 200);
  assert.equal(response.headers.location, address ?? undefined);
  if (address) {
    assert.equal(response.body, '');
  } else {
    assert.ok(response.body.includes(localSignOut));
  }
  assert.equal(logs.some(isWarning), false);
}

/** End the local session without exposing a refused provider address. */
async function refusesProvider(_name: string, address: string)
{
  const { response, logs } = await signOut(address);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers.location, undefined);
  assert.ok(response.body.includes(localSignOut));
  const sessionCookie = response.cookies.find(isSessionCookie);
  assert.ok(sessionCookie);
  assert.equal(sessionCookie.value, '');
  assert.equal(sessionCookie.maxAge, 0);
  const logged = JSON.stringify(logs);
  assert.equal(logged.includes(address), false);
  assert.equal(logs.some(warnedAboutProtocol), true);
}

/** Check the local reply for each provider result independently of sign-in. */
function logoutReplies()
{
  afterEach(close);
  const accepted: [string, string | null][] = [
    ['an https address', 'https://idp.example/logout?client_id=c'],
    ['a localhost address', 'http://localhost:8080/oidc/v1/end_session'],
    ['no address', null],
  ];
  const refused: [string, string][] = [
    ['a javascript: address', 'javascript:alert(1)'],
    ['a data: address', 'data:text/html,hi'],
    ['an ftp: address', 'ftp://idp.example/logout'],
  ];

  it.each(accepted)('navigates to %s or reports local-only sign-out', acceptsProvider);
  it.each(refused)('sends none, and still clears the session, when it is given %s', refusesProvider);
}

describe('POST /auth/logout reply', logoutReplies);
