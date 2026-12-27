/** @file Check repeated sign-in parameters and keep welcome failures out of browser redirects. */

import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import * as welcome from '@opencrane/agents-personal-onboarding-welcome/entry';
import { decodeFlow } from '@opencrane/auth/flow';
import { pgDb } from '@opencrane/projections-database/postgres';

import {
  DEFAULT_MOCK_USER, startMockOidcProvider,
} from '../../../../../tests/fixtures/auth/src/mock-oidc-provider.ts';
import { buildServer } from '../../../src/server.ts';
import { loginWithReturnPath } from '../../support/onboarding/onboarding-login.ts';
import * as survey from '../../support/onboarding/survey-server.ts';
import { parseJsonLines } from '../../support/process/process.ts';
import { session } from '../../survey/answers.ts';

const home = '/';
const workspace = '/workspace';
const welcomeFailure = 'Could not check welcome progress after sign-in';
const integrationTimeoutMs = 120_000;

/** Use a loopback sign-in provider for the member created by the welcome fixture. */
async function memberSignIn(failDiscovery = 0)
{
  const user = { ...DEFAULT_MOCK_USER, sub: session.sub, orgId: session.orgId };
  const options = { user, failDiscovery };
  const provider = await startMockOidcProvider(options);
  onTestFinished(provider.close);
  return {
    ...survey.config, issuerUrl: provider.url, clientId: provider.clientId,
    allowInsecureRequests: true,
  };
}

/** Ignore a repeated destination but keep the approval and freshness parameters strict. */
async function repeatedQuery()
{
  const config = await memberSignIn();
  const app = buildServer(config);
  try
  {
    const url = '/auth/login?returnTo=/workspace&returnTo=/claim';
    const reply = await app.inject({ url });
    assert.equal(reply.statusCode, 302);
    /** Find the protected destination chosen before the browser visits the provider. */
    function isFlow(cookie: typeof reply.cookies[number])
    {
      return cookie.name === config.flowCookieName;
    }
    const cookie = reply.cookies.find(isFlow);
    assert.ok(cookie);
    const flow = decodeFlow(config, cookie.value);
    assert.equal(flow.returnTo, home);

    const approval = 'a'.repeat(64);
    const duplicate = `approval=${approval}&approval=${approval}`;
    for (const query of [duplicate, 'fresh=1&fresh=1'])
    {
      const request = { url: `/auth/login?${query}` };
      const refusal = await app.inject(request);
      assert.equal(refusal.statusCode, 400);
      assert.equal(refusal.cookies.length, 0);
      assert.equal(refusal.headers.location, undefined);
    }
  }
  finally
  {
    await app.close();
  }
}
it('discards repeated return paths and refuses repeated security parameters', repeatedQuery);

/** The callback may identify an organisation mismatch without exposing the account. */
async function differentOrganisation()
{
  const settings = await memberSignIn();
  const config = { ...settings, expectedOrgId: 'another-organisation' };
  const app = buildServer(config);
  try
  {
    const headers = { accept: 'text/html' };
    const location = await loginWithReturnPath(app, config, workspace, headers);
    assert.equal(location, '/signin/rejected?reason=organisation');
  }
  finally
  {
    await app.close();
  }
}
it('limits a wrong-organisation redirect to the public reason', differentOrganisation);

/** Show only the provider refusal code when discovery fails before a flow starts. */
async function unavailableProvider()
{
  const config = await memberSignIn(1);
  const app = buildServer(config);
  try
  {
    const headers = { accept: 'text/html' };
    const request = { url: '/auth/login', headers };
    const reply = await app.inject(request);
    assert.equal(reply.statusCode, 302);
    assert.equal(reply.headers.location, '/signin/rejected?reason=unavailable');
    assert.equal(reply.cookies.length, 2);
    for (const cookie of reply.cookies)
    {
      assert.equal(cookie.value, '');
      assert.equal(cookie.maxAge, 0);
    }
  }
  finally
  {
    await app.close();
  }
}
it('clears both cookies before the provider failure redirect', unavailableProvider);

/** Observe the final warning after the logger has removed private fields. */
async function welcomeFailureAfterSignIn()
{
  await survey.start();
  onTestFinished(survey.close);
  const config = await memberSignIn();
  /** Use the signed identity to look up the same member as the welcome fixture. */
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject);
  }
  const onboarding = {
    silo: survey.binding.silo, binding: survey.binding, store: survey.nats.store,
    db: pgDb(survey.dbs.queue), keys: survey.keys, feed: { memberId },
  };
  const lines: string[] = [];
  /** Keep only this test's log lines in memory. */
  function write(message: string)
  {
    lines.push(message);
  }
  vi.stubEnv('LOG_LEVEL', 'warn');
  /** Restore the test process's original log level after closing the listener. */
  function restoreLogLevel()
  {
    vi.unstubAllEnvs();
  }
  onTestFinished(restoreLogLevel);
  const settings = { onboarding, logDestination: { write } };
  const app = buildServer(config, settings);
  const next = vi.spyOn(welcome, 'onboardingDestination');
  const message = 'Welcome store unavailable';
  const failure = Object.assign(new Error(message), { cookie: 'PRIVATE_COOKIE' });
  const text = 'Welcome read failed';
  try
  {
    for (const cause of [failure, text, Symbol('PRIVATE_SYMBOL')])
    {
      next.mockRejectedValueOnce(cause);
      const destination = await loginWithReturnPath(app, config, workspace);
      assert.equal(destination, home);
    }
    assert.equal(next.mock.calls.length, 3);
    const output = lines.join('');
    assert.ok(!output.includes('PRIVATE_'));
    const logged = z.object({ message: z.string(), cookie: z.string() });
    const loggedReason = z.union([logged, z.string()]);
    const reason = loggedReason.optional();
    const warning = z.object({ msg: z.literal(welcomeFailure), err: reason });
    const warnings = parseJsonLines(output, warning);
    assert.deepEqual(warnings, [
      { msg: welcomeFailure, err: { message, cookie: '[Redacted]' } },
      { msg: welcomeFailure, err: text },
      { msg: welcomeFailure },
    ]);
  }
  finally
  {
    next.mockRestore();
    await app.close();
  }
}
it('keeps welcome failures in checked logs and sends the signed-in browser home',
  welcomeFailureAfterSignIn, integrationTimeoutMs);
