/** @file Verify sign-in, session and logout behaviour with a local identity provider. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { afterEach, describe, it } from 'vitest';

import { loadAuthConfig, type AuthConfig } from '@opencrane/auth/config';
import { decodeSession, encodeSession, hasRecentAuth } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import {
  DEFAULT_MOCK_USER, MOCK_ID_TOKEN_LIFETIME_SECONDS, startMockOidcProvider,
} from '../../../../tests/fixtures/auth/src/mock-oidc-provider.ts';
import type {
  MockClaims, MockOidcOptions, MockOidcProvider, MockUser,
} from '../../../../tests/fixtures/auth/src/mock-oidc-provider.types.ts';
import {
  buildLoginRedirect, buildLogoutUrl, completeLogin, OidcLoginError,
} from '../src/oidc-client.ts';

const providers: MockOidcProvider[] = [];
const millisecondsPerSecond = 1_000;
const hourSeconds = 3_600;
const shortSessionSeconds = 60;
const recentSignInSeconds = 30;
const member: MockUser = { sub: 'user-1', orgId: 'org-1', roles: ['member'] };
const otherOrganisation = 'org-2';
const organisationMismatch = 'different organisation';
const rejectedByProvider = 'rejected the login';
const callbackClaim = 'state';
/** Model a different sign-in attempt without relying on a random second redirect. */
const otherFlow = {
  stateToken: 'a-different-state',
  nonce: 'a-different-nonce',
} as const;
const minimumVerifierLength = 43;
const loginPath = '/authorize';
const testToken = 'test-id-token';

/** Stop all local providers even when a test fails partway through sign-in. */
async function closeProviders()
{
  const closing: Promise<void>[] = [];
  for (const provider of providers.splice(0))
  {
    closing.push(provider.close());
  }
  await Promise.all(closing);
}
afterEach(closeProviders);

/** Use only the provider created for this test and allow HTTP on its loopback address. */
async function setup(options: MockOidcOptions = {}, overrides: Partial<AuthConfig> = {})
{
  const provider = await startMockOidcProvider(options);
  providers.push(provider);
  const settings = {
    issuerUrl: provider.url,
    clientId: provider.clientId,
    allowInsecureRequests: true,
    ...overrides,
  };
  const config = testAuthConfig(settings);
  return { provider, config };
}

/** Follow the browser's first redirect, leaving the callback for the test to inspect. */
async function startAndReturn(config: AuthConfig)
{
  const flow = await buildLoginRedirect(config);
  const request: RequestInit = { redirect: 'manual' };
  const response = await fetch(flow.url, request);
  const location = response.headers.get('location');
  assert.ok(location);
  const callback = new URL(location);
  return { flow, callback };
}

/** Complete the provider's real code exchange and return the verified session. */
async function signIn(config: AuthConfig)
{
  const { flow, callback } = await startAndReturn(config);
  const { session } = await completeLogin(config, callback, flow);
  return session;
}

type LoginAttempt = ReturnType<typeof signIn> | ReturnType<typeof completeLogin>;

async function rejectedLogin(attempt: LoginAttempt): Promise<OidcLoginError>
{
  try
  {
    await attempt;
  }
  catch (error)
  {
    assert(error instanceof OidcLoginError);
    return error;
  }
  assert.fail('The provider accepted a login that should have been rejected.');
}

async function expectLoginRejected(attempt: LoginAttempt, message: string)
{
  const error = await rejectedLogin(attempt);
  assert.ok(error.message.includes(message));
}

/** Compare the session and token lifetimes in the same units. */
function nowSeconds()
{
  return Math.floor(Date.now() / millisecondsPerSecond);
}

async function checksRedirect()
{
  const { provider, config } = await setup();
  const redirect = await buildLoginRedirect(config);
  const url = new URL(redirect.url);
  const params = url.searchParams;
  const hash = createHash('sha256');
  hash.update(redirect.codeVerifier);
  const challenge = hash.digest('base64url');

  assert.equal(url.origin + url.pathname, provider.url + loginPath);
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('client_id'), provider.clientId);
  assert.equal(params.get('redirect_uri'), config.redirectUri);
  assert.equal(params.get('scope'), config.scopes);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.get('code_challenge'), challenge);
  assert.equal(params.get(callbackClaim), redirect.state);
  assert.equal(params.get('nonce'), redirect.nonce);
}

async function recoversDiscovery()
{
  const options = { failDiscovery: 1 };
  const { config } = await setup(options);
  await assert.rejects(buildLoginRedirect(config));
  const redirect = await buildLoginRedirect(config);
  assert.ok(redirect.url.includes(loginPath));
}

function loginRedirects()
{
  it('asks the provider for PKCE (S256), state and a nonce',
    checksRedirect);
  it('does not keep a failed discovery: the next login works once the provider recovers',
    recoversDiscovery);
}
describe('buildLoginRedirect', loginRedirects);

async function checksIdentity()
{
  const { config } = await setup();
  const session = await signIn(config);
  assert.equal(session.sub, 'user-1');
  assert.equal(session.orgId, 'org-1');
  assert.deepEqual(session.roles, ['member']);
  assert.equal(session.authTime, DEFAULT_MOCK_USER.authTime);
}

async function rejectsEmptySubject()
{
  const options = { user: { ...member, sub: '' } };
  const { config } = await setup(options);
  await expectLoginRejected(signIn(config), 'no subject claim');
}

async function rejectsMissingOrganisation(orgId: string | undefined)
{
  const user: MockUser = orgId === undefined ? { sub: 'user-1', roles: [] } : { ...member, orgId };
  const options = { user };
  const { config } = await setup(options);
  await expectLoginRejected(signIn(config), 'no "org_id" claim');
}

async function checksExpectedOrganisation()
{
  const otherPin = { expectedOrgId: otherOrganisation };
  const wrong = await setup({}, otherPin);
  await expectLoginRejected(signIn(wrong.config), organisationMismatch);

  const pin = { expectedOrgId: 'org-1' };
  const right = await setup({}, pin);
  const session = await signIn(right.config);
  assert.equal(session.orgId, 'org-1');
}

function verifiesIdentity()
{
  it('builds the session from the ID token, using the provider auth_time',
    checksIdentity);
  it('rejects an empty subject', rejectsEmptySubject);
  const missing = it.each([undefined, '']);
  missing('rejects an ID token whose organisation claim is %j', rejectsMissingOrganisation);
  it('only lets in the expected organisation', checksExpectedOrganisation);
}
describe('completeLogin: who signed in', verifiesIdentity);

function organisationPin()
{
  // Builds the config the way a production start-up does, from environment
  // variables, so the pin is proved from the env var all the way to the callback.
  async function productionSetup(expectedOrgId: string)
  {
    const provider = await startMockOidcProvider();
    providers.push(provider);
    const environment = {
      NODE_ENV: 'production',
      OIDC_ISSUER_URL: provider.url,
      OIDC_CLIENT_ID: provider.clientId,
      OIDC_REDIRECT_URI: 'https://app.example.test/auth/callback',
      OIDC_COOKIE_SECRET: 'a'.repeat(32),
      OIDC_EXPECTED_ORG_ID: expectedOrgId,
      OIDC_ALLOW_INSECURE_REQUESTS: 'true', // The mock provider speaks plain HTTP.
    };
    return loadAuthConfig(environment);
  }

  async function refusesOtherOrganisation()
  {
    const config = await productionSetup(otherOrganisation); // the mock person belongs to org-1
    const { flow, callback } = await startAndReturn(config);

    const attempt = completeLogin(config, callback, flow);
    const error = await rejectedLogin(attempt);
    // The reason never names either organisation, so it is safe to show or log.
    assert.equal(error.message, 'this account belongs to a different organisation');
    assert.equal(error.cause, undefined);
  }
  it('refuses a person from another organisation with a fixed reason and no session',
    refusesOtherOrganisation);

  async function acceptsPinnedOrganisation()
  {
    const config = await productionSetup('org-1');
    const session = await signIn(config);
    assert.equal(session.sub, 'user-1');
    assert.equal(session.orgId, 'org-1');
  }
  it('lets in a person from the pinned organisation',
    acceptsPinnedOrganisation);

  async function checksIssuerAndSubject()
  {
    const settings = { expectedOrgId: otherOrganisation };
    const allowed = await setup({}, settings);
    const identity = { issuer: allowed.provider.url, subject: 'user-1' };
    allowed.config.extraIdentities.push(identity);
    const session = await signIn(allowed.config);
    assert.equal(session.sub, 'user-1');
    assert.equal(session.orgId, 'org-1');

    const otherUser = { user: { ...member, sub: 'user-2' } };
    const otherSubject = await setup(otherUser, settings);
    const firstSubject = { issuer: otherSubject.provider.url, subject: 'user-1' };
    otherSubject.config.extraIdentities.push(firstSubject);
    await expectLoginRejected(signIn(otherSubject.config), organisationMismatch);

    const otherIssuer = { issuer: 'https://other-idp.example.test', subject: 'user-1' };
    const otherSettings = { ...settings, extraIdentities: [otherIssuer] };
    const wrongIssuer = await setup({}, otherSettings);
    await expectLoginRejected(signIn(wrongIssuer.config), organisationMismatch);
  }
  it('lets in only the configured issuer and subject from another organisation',
    checksIssuerAndSubject);

  async function refusesMissingOrganisation()
  {
    const options = { user: { sub: 'user-1', roles: [] } };
    const settings = { expectedOrgId: 'org-1' };
    const { config } = await setup(options, settings);
    await expectLoginRejected(signIn(config), 'no "org_id" claim');
  }
  it('does not decide on the organisation alone: a missing organisation claim is refused too',
    refusesMissingOrganisation);
}
describe('completeLogin: sign-in pinned to the silo organisation', organisationPin);

async function readsRoleKeys()
{
  const orgClaim = 'urn:zitadel:iam:user:resourceowner:id';
  const rolesClaim = 'urn:zitadel:iam:org:project:roles';
  const grant = { '300': 'acme.idp.example.test' };
  const claims = { [orgClaim]: 'org-77', [rolesClaim]: { admin: grant, member: grant } };
  const user: MockUser = { sub: 'user-1', roles: [], claims };
  const options = { user };
  const settings = { orgClaim, rolesClaim };
  const { config } = await setup(options, settings);
  const session = await signIn(config);
  assert.equal(session.orgId, 'org-77');
  assert.deepEqual(session.roles, ['admin', 'member']);
}

const roleClaims: [string, MockClaims[string], string[]][] = [
  ['a list with something that is not a name in it', ['admin', 7, null], ['admin']],
  ['a plain string', 'admin', []],
  ['null', null, []],
];

async function checksRoleClaim(_label: string, roles: MockClaims[string], expected: string[])
{
  const options = { user: { ...member, claims: { roles } } };
  const { config } = await setup(options);
  const session = await signIn(config);
  assert.deepEqual(session.roles, expected);
}

function checksClaims()
{
  it('reads the Zitadel organisation claim and its roles object (the keys are the roles)',
    readsRoleKeys);
  const check = it.each(roleClaims);
  check('reads %s as the roles claim', checksRoleClaim);
}
describe('completeLogin: claim shapes', checksClaims);

async function missingSignInTime()
{
  const options = { user: member };
  const { config } = await setup(options);
  const session = await signIn(config);

  assert.equal(session.authTime, 0);
  assert.equal(hasRecentAuth(config, session), false);
}

async function checksSignInTime()
{
  const thirtySecondsAgo = nowSeconds() - recentSignInSeconds;
  const freshUser = { user: { ...member, authTime: thirtySecondsAgo + 0.6 } };
  const fresh = await setup(freshUser);
  const session = await signIn(fresh.config);
  assert.equal(session.authTime, thirtySecondsAgo);
  assert.equal(hasRecentAuth(fresh.config, session), true);

  const oldUser = { user: { ...member, authTime: nowSeconds() - hourSeconds } };
  const old = await setup(oldUser);
  const older = await signIn(old.config);
  assert.equal(hasRecentAuth(old.config, older), false);
}

function authenticationTime()
{
  it('turns a missing auth_time into 0, so the step-up check refuses (no fail-open)',
    missingSignInTime);
  it('keeps a real auth_time, so a fresh sign-in passes the step-up check and an old one does not',
    checksSignInTime);
}
describe('completeLogin: step-up time', authenticationTime);

async function checksTokenLimit()
{
  const { config } = await setup();
  const before = nowSeconds();
  const { exp } = await signIn(config);
  assert.ok(exp >= before + MOCK_ID_TOKEN_LIFETIME_SECONDS);
  assert.ok(exp <= nowSeconds() + MOCK_ID_TOKEN_LIFETIME_SECONDS);
}

async function checksSessionLimit()
{
  const settings = { sessionMaxAgeSeconds: shortSessionSeconds };
  const { config } = await setup({}, settings);
  const before = nowSeconds();
  const { exp } = await signIn(config);
  assert.ok(exp >= before + shortSessionSeconds);
  assert.ok(exp <= nowSeconds() + shortSessionSeconds);
}

function expiry()
{
  it('never outlives the ID token',
    checksTokenLimit);
  it('never outlives sessionMaxAgeSeconds either',
    checksSessionLimit);
}
describe('completeLogin: session expiry', expiry);

async function changedState()
{
  const { provider, config } = await setup();
  const { flow, callback } = await startAndReturn(config);
  const changed = { ...flow, state: otherFlow.stateToken };
  await expectLoginRejected(completeLogin(config, callback, changed), rejectedByProvider);
  const requests = provider.tokenRequests();
  assert.equal(requests.length, 0);
}

async function missingState()
{
  const { config } = await setup();
  const { flow, callback } = await startAndReturn(config);
  callback.searchParams.delete(callbackClaim);
  await expectLoginRejected(completeLogin(config, callback, flow), rejectedByProvider);
}

async function changedNonce()
{
  const { config } = await setup();
  const { flow, callback } = await startAndReturn(config);
  const changed = { ...flow, nonce: otherFlow.nonce };
  await expectLoginRejected(completeLogin(config, callback, changed), rejectedByProvider);
}

async function wrongVerifier()
{
  const { config } = await setup();
  const { flow, callback } = await startAndReturn(config);
  const changed = { ...flow, codeVerifier: 'a'.repeat(minimumVerifierLength) };
  const attempt = completeLogin(config, callback, changed);
  const error = await rejectedLogin(attempt);
  assert.ok(error.message.includes(rejectedByProvider));
  assert.ok(Object.hasOwn(error, 'cause'));
}

function checksLoginRefusals()
{
  it('rejects a callback whose state is not the one this browser started with',
    changedState);
  it('rejects a callback that carries no state at all',
    missingState);
  it('rejects an ID token that was issued for a different nonce',
    changedNonce);
  it('rejects a code exchange that uses the wrong PKCE verifier, and keeps the cause',
    wrongVerifier);
}
describe('completeLogin: attacks and failures', checksLoginRefusals);

async function checksClientSecret()
{
  const options = { clientSecret: 's3cret' };
  const settings = { clientSecret: 's3cret' };
  const { provider, config } = await setup(options, settings);
  await signIn(config);
  const requests = provider.tokenRequests();
  const first = requests[0];
  assert.ok(first);
  assert.equal(first['client_id'], provider.clientId);
  assert.equal(first['client_secret'], settings.clientSecret);
}

function authenticatesClient()
{
  it('sends the client secret to the token endpoint when one is configured',
    checksClientSecret);
}
describe('completeLogin: client authentication', authenticatesClient);

async function providerLogoutAddress()
{
  const endSessionEndpoint = 'https://identity.example.test/logout/member';
  const options = { endSessionEndpoint };
  const { config } = await setup(options);
  const address = await buildLogoutUrl(config, testToken);
  assert.ok(address);
  const url = new URL(address);
  assert.equal(url.origin + url.pathname, endSessionEndpoint);
}

function logoutUrls()
{
  it('uses the custom logout address from provider discovery', providerLogoutAddress);

  async function requiresBoundSession()
  {
    const { config } = await setup();
    assert.equal(await buildLogoutUrl(config, undefined), null);
  }
  it('does not offer an unbound provider logout for an older session',
    requiresBoundSession);
  async function includesRedirectAndIdentity()
  {
    const postLogoutRedirectUri = 'https://app.example.test/signed-out';
    const settings = { postLogoutRedirectUri };
    const { provider, config } = await setup({}, settings);
    const address = await buildLogoutUrl(config, testToken);
    assert.ok(address);
    const url = new URL(address);

    assert.equal(url.origin + url.pathname, `${provider.url}/endsession`);
    assert.equal(url.searchParams.get('client_id'), provider.clientId);
    assert.equal(url.searchParams.get('id_token_hint'), testToken);
    assert.equal(url.searchParams.get('post_logout_redirect_uri'), postLogoutRedirectUri);
  }
  it('points at the provider logout with client_id and the post-logout redirect',
    includesRedirectAndIdentity);

  async function omitsMissingRedirect()
  {
    const { config } = await setup();
    const address = await buildLogoutUrl(config, testToken);
    assert.ok(address);
    const url = new URL(address);

    assert.equal(url.searchParams.has('post_logout_redirect_uri'), false);
  }
  it('leaves post_logout_redirect_uri out when none is configured',
    omitsMissingRedirect);

  async function requiresEndSessionAddress()
  {
    const options = { endSession: false };
    const { config } = await setup(options);
    assert.equal(await buildLogoutUrl(config, testToken), null);
  }
  it('is null when the provider has no end_session_endpoint',
    requiresEndSessionAddress);

  async function handlesOfflineProvider()
  {
    const { provider, config } = await setup();
    await provider.close();

    assert.equal(await buildLogoutUrl(config, testToken), null);
  }
  it('is null, not an error, when the provider cannot be reached',
    handlesOfflineProvider);
}
describe('buildLogoutUrl', logoutUrls);


const verificationClaims = [true, false, 'true', undefined];

async function emailClaims(verified: typeof verificationClaims[number])
{
  const claims = { email: ' Alice@Example.test ', email_verified: verified };
  const user = { ...member, claims };
  const options = { user };
  const { config } = await setup(options);
  const session = await signIn(config);
  const cookie = encodeSession(config, session);
  const restored = decodeSession(config, cookie);
  assert.equal(restored.email, ' Alice@Example.test ');
  assert.equal(restored.emailVerified, verified === true);
}
const checkVerification = it.each(verificationClaims);
checkVerification('keeps signed email claims safely (%s)', emailClaims);
