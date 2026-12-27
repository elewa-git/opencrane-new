/** @file Exercise personal key HTTP checks and keep private Gateway diagnostics out of replies. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyBaseLogger } from 'fastify';
import { expectTypeOf, it, onTestFinished, vi } from 'vitest';

import { encodeSession, type SessionData } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createLogger } from '@opencrane/observability';
import { personalConnectionSettingsSchema } from '@opencrane/protocol/personal-connections';
import * as connectionMethods from '@opencrane/tools-accounts/personal/setup';

import * as keyRoutes from '../../../src/integrations/personal/personal-key-routes.ts';
import * as needsRoutes from '../../../src/integrations/access/personal-needs-route.ts';
import * as providerRoutes from '../../../src/integrations/personal/personal-oauth-routes.ts';
import * as profileRoutes from '../../../src/integrations/profiles/profile-routes.ts';
import { accountRoutes } from '../../../src/runtime/account-settings.ts';
import { type BuildServerOptions, registerRoutes } from '../../../src/server.ts';
import { ActorId, HttpMethod } from '../../conversations/examples.ts';
import { personalKeyFixture } from '../../support/connections/personal-key.ts';
import { readFailure } from '../../tools/integrations/support/access-replies.ts';
import { IntegrationExample } from '../../tools/integrations/support/examples.ts';
import { AccountCommand, AccountHint, stagedKey } from '../account-examples.ts';

const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
const fixtureTimeoutMs = 120_000;
const signedIn = 'signed-in';
const needsPath = '/api/my/tools/needs?assistantId=assistant';
const refusedReply = 'refused';
const invalidInput = 'invalid_input';
const invalid = { status: refusedReply, reason: invalidInput };

/** Vary one access condition at a time before the request reaches the key store. */
const Guard = {
  Session: 'session',
  Organisation: 'organisation',
  Origin: 'origin',
  Silo: 'silo',
  Member: 'member',
} as const;

/** Distinguish a TLS trust failure, a rejected identity and a failed key store. */
const Fault = {
  Tls: 'tls',
  Identity: 'identity',
  Custody: 'custody',
} as const;

/** Keep refusal reasons independent from the route’s own implementation. */
const Refusal = {
  Session: 'no_session',
  Organisation: 'wrong_organisation',
  Origin: 'wrong_origin',
  Silo: 'wrong_silo',
  Member: 'access_required',
  Identity: 'identity_unverified',
} as const;

type RouteFixture = Awaited<ReturnType<typeof routeFixture>>;
type AccessGuard = typeof Guard[keyof typeof Guard];
type Failure = typeof Fault[keyof typeof Fault];

/** Sign one member in and capture only Server warnings, separately from Gateway logs. */
async function routeFixture()
{
  const setup = await personalKeyFixture();
  const policy = await setup.publish();
  await setup.grant(ActorId.Alice);
  const logs: string[] = [];

  /** Save the complete log line so the test can check both messages and attached data. */
  function write(line: string)
  {
    logs.push(line);
  }
  const loggerInstance: FastifyBaseLogger = createLogger('personal-key-test', {
    level: 'warn', destination: { write },
  });
  const app = Fastify({ loggerInstance });

  /** Close the routes before stopping their backing stores. */
  async function closeApp()
  {
    await app.close();
  }
  onTestFinished(closeApp);

  /** Resolve only the subject issued to the signed-in member. */
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject === signedIn ? ActorId.Alice : undefined);
  }

  /** Supply a synthetic key reference without persisting any key material. */
  function staged()
  {
    return Promise.resolve(stagedKey);
  }
  const stage = vi.fn(staged);
  const options = {
    silo: 'test', binding: setup.binding, store: setup.nats.store, db: setup.db,
    feed: { memberId },
    personalKeys: { custody: { stage }, db: setup.db, verify: setup.verify },
  };
  keyRoutes.registerPersonalKeyRoutes(app, config, options);
  needsRoutes.registerPersonalConnectionNeeds(app, config, options);
  const session: SessionData = {
    sub: signedIn, orgId: IntegrationExample.Organisation, roles: [],
    authTime: 1790856000, exp: 2000000000,
  };

  /** Sign each changed session so the route must check its contents. */
  function headers(patch: Partial<SessionData> = {})
  {
    const encoded = encodeSession(config, { ...session, ...patch });
    return { origin: IntegrationExample.Origin, cookie: `${config.cookieName}=${encoded}` };
  }
  const payload = {
    action: AccountCommand.Create, connectionId: policy.connectionId,
    changeRef: randomUUID(), expectedSequence: 0, expectedGeneration: 0,
    material: setup.accounts[0].key,
  };
  const path = `/api/my/tools/${setup.serverId}/profiles/personal/key`;
  return { setup, app, options, stage, headers, payload, path, logs };
}

/** Change one request or installation setting and specify the expected write refusal. */
function untrustedRequest(test: RouteFixture, guard: AccessGuard)
{
  const headers = test.headers();
  switch (guard)
  {
    case Guard.Session:
      headers.cookie = '';
      return { headers, expected: 401, reason: Refusal.Session };
    case Guard.Organisation:
      return {
        headers: test.headers({ orgId: IntegrationExample.Foreign }),
        expected: 403, reason: Refusal.Organisation,
      };
    case Guard.Origin:
      return {
        headers: { ...headers, origin: 'https://foreign.example.test' },
        expected: 403, reason: Refusal.Origin,
      };
    case Guard.Silo:
      test.options.silo = IntegrationExample.Foreign;
      return { headers, expected: 503, reason: Refusal.Silo };
    case Guard.Member:
      return { headers: test.headers({ sub: 'unresolved' }), expected: 403, reason: Refusal.Member };
  }
}

/** Check both read routes as well as the write, except when testing the write-only origin rule. */
async function refusesUntrustedRoutes(guard: AccessGuard)
{
  const test = await routeFixture();
  const { headers, expected, reason } = untrustedRequest(test, guard);
  const before = test.setup.remote.connections();
  const append = vi.spyOn(test.setup.nats.store, 'append');
  const historyRead = vi.spyOn(test.setup.nats.store, 'readStream');
  const query = vi.spyOn(test.setup.db, 'query');
  try
  {
    const request = { method: HttpMethod.Write, url: test.path, headers, payload: test.payload };
    const reply = await test.app.inject(request);
    assert.equal(reply.statusCode, expected, reply.body);
    assert.equal(readFailure(reply).reason, reason);
    if (guard !== Guard.Origin)
    {
      const settings = `/api/my/tools/${test.setup.serverId}/connection`;
      for (const url of [settings, needsPath])
      {
        const read = await test.app.inject({ method: HttpMethod.Read, url, headers });
        const refusedNeeds: boolean = guard === Guard.Silo && url === needsPath;
        const readStatus: number = refusedNeeds ? 403 : expected;
        assert.equal(read.statusCode, readStatus, read.body);
        assert.equal(readFailure(read).reason, reason);
      }
    }
    assert.equal(test.stage.mock.calls.length, 0);
    assert.equal(append.mock.calls.length, 0);
    assert.equal(historyRead.mock.calls.length, 0);
    assert.equal(query.mock.calls.length, 0);
    assert.equal(test.setup.remote.connections(), before);
  }
  finally
  {
    append.mockRestore();
    historyRead.mockRestore();
    query.mockRestore();
  }
}

it.each(Object.values(Guard))(
  'refuses HTTP %s failures before identity calls or custody writes',
  refusesUntrustedRoutes, fixtureTimeoutMs);

/** Introduce one failure with a known cause at the boundary that owns its diagnostic. */
function arrangeFailure(test: RouteFixture, failure: Failure)
{
  if (failure === Fault.Tls)
  {
    test.setup.remote.untrust();
    return { expectedStatus: 422, reason: Refusal.Identity, diagnostic: 'tls_untrusted' };
  }
  if (failure === Fault.Identity)
  {
    test.payload.material = 'invalid-synthetic-key';
    return { expectedStatus: 422, reason: Refusal.Identity, diagnostic: 'invalid_reply' };
  }

  /** Put the key in both errors to catch accidental exposure of either message. */
  function failedStage(): never
  {
    const cause = Object.assign(new Error(test.payload.material), { code: 'ECONNRESET' });
    throw new Error(`Private adapter ${test.payload.material}`, { cause });
  }
  test.stage.mockImplementation(failedStage);
  return { expectedStatus: 503, reason: AccountHint.Unavailable, diagnostic: 'connection_reset' };
}

/** Check that only the responsible service records a cause and neither service exposes the key. */
async function classifiesFailureWithoutCredentials(failure: Failure)
{
  const test = await routeFixture();
  const { expectedStatus, reason, diagnostic } = arrangeFailure(test, failure);
  const request = {
    method: HttpMethod.Write, url: test.path, headers: test.headers(), payload: test.payload,
  };
  const reply = await test.app.inject(request);
  assert.equal(reply.statusCode, expectedStatus, reply.body);
  assert.equal(readFailure(reply).reason, reason);
  const serverOutput = test.logs.join('\n');
  const gatewayOutput = test.setup.gatewayLogs.join('\n');
  if (failure === Fault.Custody)
    assert.ok(serverOutput.includes(diagnostic));
  else
  {
    assert.ok(gatewayOutput.includes(diagnostic));
    assert.ok(serverOutput.includes(Refusal.Identity));
    assert.ok(!serverOutput.includes(diagnostic));
  }
  assert.ok(!reply.body.includes(diagnostic));
  const output = serverOutput + gatewayOutput;
  const visible = output + reply.body;
  const key = Buffer.from(test.payload.material);
  assert.ok(!visible.includes(test.payload.material));
  assert.ok(!visible.includes(key.toString('base64')));
  assert.ok(!output.includes('Private adapter'));
}

it.each(Object.values(Fault))(
  'classifies %s failure causes without logging credential-bearing messages',
  classifiesFailureWithoutCredentials, fixtureTimeoutMs);

/** Reject unexpected query fields and malformed or oversized keys before contacting the provider. */
async function refusesInvalidRouteInput()
{
  const test = await routeFixture();
  const before = test.setup.remote.connections();
  const badReads = [
    `/api/my/tools/${test.setup.serverId}/connection?owner=foreign`,
    '/api/my/tools/needs',
    `${needsPath}&owner=foreign`,
  ];
  for (const url of badReads)
  {
    const reply = await test.app.inject({ method: HttpMethod.Read, url, headers: test.headers() });
    assert.equal(reply.statusCode, 400);
    assert.deepEqual(readFailure(reply), invalid);
  }
  const oversizedKeyBytes = 9_000;
  const badKeys = [
    { material: 'has spaces', expected: 400 },
    { material: 'a'.repeat(oversizedKeyBytes), expected: 413 },
  ];
  for (const { material, expected } of badKeys)
  {
    const payload = { ...test.payload, material };
    const request = { method: HttpMethod.Write, url: test.path, headers: test.headers(), payload };
    const reply = await test.app.inject(request);
    assert.equal(reply.statusCode, expected);
    assert.deepEqual(readFailure(reply), invalid);
  }
  assert.equal(test.stage.mock.calls.length, 0);
  assert.equal(test.setup.remote.connections(), before);
}

it('gives malformed route inputs typed reasons before using a key',
  refusesInvalidRouteInput, fixtureTimeoutMs);

/** Report a lookup failure without returning private URLs or credential-bearing messages. */
async function keepsNeedsFailurePrivate()
{
  const test = await routeFixture();
  const material = test.payload.material;
  const privateUrl = `https://private.example.test/?key=${material}`;
  const cause = Object.assign(new Error(privateUrl), { code: 'ECONNREFUSED' });
  const failed = new Error(`Private lookup ${material}`, { cause });
  const lookup = vi.spyOn(test.options.feed, 'memberId');
  lookup.mockRejectedValue(failed);
  try
  {
    const request = { method: HttpMethod.Read, url: needsPath, headers: test.headers() };
    const reply = await test.app.inject(request);
    assert.equal(reply.statusCode, 503);
    const unavailable = { status: AccountHint.Unavailable, reason: AccountHint.Unavailable };
    assert.deepEqual(readFailure(reply), unavailable);
    const output = test.logs.join('\n');
    const visible = output + reply.body;
    assert.ok(output.includes('connection.needs'));
    assert.ok(output.includes('connection_refused'));
    assert.ok(!visible.includes(material));
    assert.ok(!output.includes('private.example.test'));
    assert.ok(!output.includes('Private lookup'));
    assert.equal(test.stage.mock.calls.length, 0);
  }
  finally
  {
    lookup.mockRestore();
  }
}

it('classifies needs failures without exposing lookup messages',
  keepsNeedsFailurePrivate, fixtureTimeoutMs);

/** Require one bounded read of the signed-in member’s choice before returning key settings. */
async function checksSavedSelection()
{
  const test = await routeFixture();
  const { serverId, nats, remote } = test.setup;
  const url = `/api/my/tools/${serverId}/connection`;
  const headers = test.headers();
  const request = { method: HttpMethod.Read, url, headers };
  const target = `connection-selection-${ActorId.Alice}-${serverId}`;
  const before = remote.connections();
  const reads = vi.spyOn(nats.store, 'readStream');
  const prepare = vi.spyOn(connectionMethods, 'connectionSetup');
  const started = performance.now();
  try
  {
    const reply = await test.app.inject(request);
    const finished = performance.now();
    assert.equal(reply.statusCode, 200, reply.body);
    const settings = personalConnectionSettingsSchema.parse(JSON.parse(reply.body));
    assert.equal(settings.serverId, serverId);
    assert.equal(settings.selectionRevision, 0);
    assert.equal(settings.selectedProfileId, undefined);
    const allowedMs = 10_000;
    let matched = 0;
    for (const [subject, first, deadline] of reads.mock.calls)
    {
      if (subject !== target)
        continue;
      matched++;
      assert.equal(first, 1);
      assert.ok(deadline !== undefined && deadline >= started + allowedMs);
      assert.ok(deadline <= finished + allowedMs);
    }
    assert.equal(matched, 1);
    const lookup = prepare.mock.calls[0]?.[0];
    assert.ok(lookup?.personalKeys);
    assert.deepEqual(Object.keys(lookup.personalKeys), ['db']);
    assert.equal(remote.connections(), before);
    assert.equal(test.stage.mock.calls.length, 0);
  }
  finally
  {
    prepare.mockRestore();
    reads.mockRestore();
  }
}
it('reads the member selection exactly once without testing or storing a key',
  checksSavedSelection, fixtureTimeoutMs);

/** Fail type checking if a key handler or a sign-in hint can read a saved credential. */
function keyRoutePermissions()
{
  type MemberReads = NonNullable<BuildServerOptions['memberReads']>;
  const keyReader = expectTypeOf<keyof NonNullable<MemberReads['personalKeys']>>();
  keyReader.toEqualTypeOf<'db'>();
  const signInReader = expectTypeOf<keyof NonNullable<MemberReads['personalOAuth']>>();
  signInReader.toEqualTypeOf<'db'>();

  type KeyOptions = NonNullable<Parameters<typeof keyRoutes.registerPersonalKeyRoutes>[2]>;
  type KeyService = NonNullable<KeyOptions['personalKeys']>;
  const custody = expectTypeOf<keyof KeyService['custody']>();
  custody.toEqualTypeOf<'stage'>();
  const signIn = expectTypeOf<keyof NonNullable<KeyOptions['personalOAuth']>>();
  signIn.toEqualTypeOf<'db'>();

  type Lookup = ReturnType<typeof connectionMethods.connectionSetup>;
  const keys = expectTypeOf<keyof NonNullable<Lookup['personalKeys']>>();
  keys.toEqualTypeOf<'db'>();
  const providers = expectTypeOf<keyof NonNullable<Lookup['personalOAuth']>>();
  providers.toEqualTypeOf<'db'>();

  type Needs = NonNullable<Parameters<typeof needsRoutes.registerPersonalConnectionNeeds>[2]>;
  const keyHint = expectTypeOf<keyof NonNullable<Needs['personalKeys']>>();
  keyHint.toEqualTypeOf<'db'>();
  const signInHint = expectTypeOf<keyof NonNullable<Needs['personalOAuth']>>();
  signInHint.toEqualTypeOf<'db'>();
}
it('limits key setup to staging and sign-in hints to availability checks', keyRoutePermissions);

/** Refuse any attempt to read stored material or use OAuth while submitting a personal key. */
function unexpectedOperation(): never
{
  throw new Error('Unexpected private operation');
}

/** Keep both forms registered when the installation has no credential service. */
async function checkDisabledForms(test: RouteFixture, options: BuildServerOptions,
  inactiveStatus: number)
{
  const app = Fastify();
  registerRoutes(app, config, options);
  const key = { url: test.path, payload: test.payload };
  const consent = {
    url: `/api/my/tools/${test.setup.serverId}/oauth/consent`,
    payload: { connectionId: test.payload.connectionId },
  };
  try
  {
    for (const form of [key, consent])
    {
      const inactive = test.headers({ sub: 'unresolved' });
      const denied = { ...form, method: HttpMethod.Write, headers: inactive };
      const refusal = await app.inject(denied);
      assert.equal(refusal.statusCode, inactiveStatus);
      const active = { ...form, method: HttpMethod.Write, headers: test.headers() };
      const unavailable = await app.inject(active);
      assert.equal(unavailable.statusCode, 503);
    }
  }
  finally
  {
    await app.close();
  }
}

/** Check membership before refusing an unavailable service whenever member reads are installed. */
async function disabledAccountServices()
{
  const test = await routeFixture();
  const { silo, store, binding, db, feed } = test.options;
  const memberReads = { silo, store, binding, db, feed };
  const before = test.setup.remote.connections();
  await checkDisabledForms(test, {}, 503);
  await checkDisabledForms(test, { memberReads }, 403);
  const disabled = accountRoutes(memberReads);
  await checkDisabledForms(test, disabled, 403);
  assert.equal(test.stage.mock.calls.length, 0);
  assert.equal(test.setup.remote.connections(), before);
}
it('checks both forms when credential services or membership are absent',
  disabledAccountServices, fixtureTimeoutMs);

/** Keep installation settings available to each form without sharing the underlying store. */
function accountServices(test: RouteFixture)
{
  /** This installation uses a key without a provider configuration. */
  function loadConfiguration()
  {
    return Promise.resolve(undefined);
  }
  const loadOAuthConfiguration = vi.fn(loadConfiguration);
  const custody = {
    stage: test.stage,
    readAccessMaterial: unexpectedOperation,
    readRevocationMaterial: unexpectedOperation,
    readRefreshMaterial: unexpectedOperation,
    claimSend: unexpectedOperation,
    prepareAttempt: unexpectedOperation,
    readAttempt: unexpectedOperation,
    recover: unexpectedOperation,
  };
  const verify = vi.fn(test.setup.verify);
  const network = { request: unexpectedOperation };
  const service = { custody, db: test.setup.db, verify, network };
  const options = {
    ...test.options, loadOAuthConfiguration, personalKeys: service, personalOAuth: service,
  };
  return { options, verify, service, custody };
}

/** Check the actual objects injected into the handlers, including methods hidden by their types. */
async function separateAccountServices()
{
  const test = await routeFixture();
  const { options, verify, service, custody } = accountServices(test);
  const keys = vi.spyOn(keyRoutes, 'registerPersonalKeyRoutes');
  const oauth = vi.spyOn(providerRoutes, 'registerPersonalOAuthRoutes');
  const hints = vi.spyOn(needsRoutes, 'registerPersonalConnectionNeeds');
  const profiles = vi.spyOn(profileRoutes, 'registerConnectionProfileRead');
  const app = Fastify();
  try
  {
    const services = accountRoutes(options);
    const readers = services.memberReads;
    assert.ok(readers?.personalKeys && readers.personalOAuth && readers.loadOAuthConfiguration);
    assert.deepEqual(Object.keys(readers.personalKeys), ['db']);
    assert.deepEqual(Object.keys(readers.personalOAuth), ['db']);
    registerRoutes(app, config, services);
    const form = keys.mock.calls[0]?.[2];
    const provider = oauth.mock.calls[0]?.[2];
    const hint = hints.mock.calls[0]?.[2];
    const profilesRead = profiles.mock.calls[0]?.[2];
    assert.ok(form?.personalKeys);
    assert.ok(provider?.personalOAuth);
    assert.equal(form, services.personalKeySettings);
    assert.equal(provider, services.personalOAuthSettings);
    assert.equal(form.loadOAuthConfiguration, readers.loadOAuthConfiguration);
    assert.equal(provider.loadOAuthConfiguration, readers.loadOAuthConfiguration);
    assert.equal(provider.personalOAuth.network, service.network);
    assert.ok(hint?.personalKeys && hint.personalOAuth);
    assert.ok(profilesRead?.personalKeys && profilesRead.personalOAuth);
    assert.deepEqual(Object.keys(profilesRead.personalKeys), ['db']);
    assert.deepEqual(Object.keys(profilesRead.personalOAuth), ['db']);
    assert.deepEqual(Object.keys(form.personalKeys.custody), ['stage']);
    assert.deepEqual(Object.keys(form.personalKeys.db), ['lock']);
    assert.ok(!form.personalOAuth || !('custody' in form.personalOAuth));
    assert.ok(!provider.personalKeys || !('custody' in provider.personalKeys));
    const methods = Object.keys(provider.personalOAuth.custody);
    methods.sort();
    assert.deepEqual(methods, ['claimSend', 'prepareAttempt', 'readAttempt', 'recover', 'stage']);
    assert.deepEqual(Object.keys(provider.personalOAuth.db), ['lock']);
    assert.deepEqual(Object.keys(hint.personalKeys), ['db']);
    assert.deepEqual(Object.keys(hint.personalOAuth), ['db']);
    const setup = connectionMethods.connectionSetup(options, config);
    assert.ok(setup.personalKeys && setup.personalOAuth);
    assert.deepEqual(Object.keys(setup.personalKeys), ['db']);
    assert.deepEqual(Object.keys(setup.personalOAuth), ['db']);
    assert.ok(!('store' in setup));
    const request = {
      method: HttpMethod.Write, url: test.path, headers: test.headers(), payload: test.payload,
    };
    const reply = await app.inject(request);
    assert.equal(reply.statusCode, 200);
    assert.equal(verify.mock.calls.length, 1);
    assert.equal(test.stage.mock.calls.length, 1);
    assert.ok(verify.mock.contexts[0] === service);
    assert.ok(test.stage.mock.contexts[0] === custody);
  }
  finally
  {
    keys.mockRestore();
    oauth.mockRestore();
    hints.mockRestore();
    profiles.mockRestore();
    await app.close();
  }
}
it('gives each account route its own operations and preserves method receivers',
  separateAccountServices, fixtureTimeoutMs);
