/** @file Check which connection method and setup hint a member sees for a remote tool. */

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expectTypeOf, it } from 'vitest';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { envelope } from '@opencrane/event-store/model-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { emptyToolPolicy } from '@opencrane/projections-tools-policy';
import {
  myToolsSchema,
  personalConnectionNeedsSchema,
} from '@opencrane/protocol-tools-personal';
import { connectionCustody } from '@opencrane/secrets/connection-custody';
import { oauthConfigurationFromFile } from '@opencrane/tools-accounts-oauth-settings/file';
import type { personalOAuthRefresh } from '@opencrane/tools-accounts-personal/refresh';
import { personalConnectionMethod } from '@opencrane/tools-accounts-personal/setup';
import { personalConnectionHint } from '@opencrane/tools-accounts-personal/testing/hint';

import type { registerPersonalOAuthRoutes } from '../../../src/integrations/personal/personal-oauth-routes.ts';
import { AccountHint, AccountReview } from '../account-examples.ts';

const catalogueLifetimeMs = 60_000;

const target = { serverId: 'orders', connectionId: 'installed' };
const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const locator = 'https://orders.example.test/mcp';
const oauth = { ...target, issuer: 'https://accounts.example.test/',
  consentEndpoint: 'https://accounts.example.test/consent', policyRevision: 1,
  endpointDigest: sha256HexOfJson(locator), clientId: 'client', protocolScopes: ['openid'],
  toolScopes: { read: ['orders.read'] },
  redirectUri: 'https://app.example.test/api/my/tools/oauth/callback',
  tokenEndpoint: 'https://accounts.example.test/token',
  identityVerification: { algorithm: 'RS256' as const, publicKey: 'test' } };

/** Offer one reviewed identity tool on the published account service. */
function readCatalogue()
{
  const policy = emptyToolPolicy();
  const tool = { name: 'read', revision: 'a'.repeat(64), reviewed: true, readOnly: true,
    suggestion: AccountReview.Allow, mode: AccountReview.Allow };
  const expiresAt = new Date(Date.now() + catalogueLifetimeMs).toISOString();
  const review = { ...policy, ...target, policyRevision: 1, published: true,
    accountMode: AccountReview.Personal, identityTool: tool.name, tools: [tool], expiresAt };
  const registration = { serverId: target.serverId, kind: AccountReview.Remote, locator, registeredBy: 'admin' };
  const event = envelope('test', 'mcp-orders', 'mcp.server_registered', registration);
  return Promise.resolve({ policy: review, registration: { sequence: 1, event } });
}
const setup = { config, readCatalogue };

/** Fail if a read tries to start a credential change. */
function noWrite(): never
{
  throw new Error('A settings read must not start a connection');
}
const keyring = { currentKeyId: 'test', keys: { test: Buffer.alloc(32, 7) } };
const custody = connectionCustody('http://127.0.0.1:1', 'custody', keyring, '/unused');
const dependencies = { custody, db: { lock: noWrite }, verify: noWrite };

/** Require a working credential store and profile lock before accepting keys. */
async function keySupport()
{
  assert.equal(await personalConnectionMethod(setup, target), undefined);
  const noLock = { ...setup, personalKeys: { custody, db: {}, verify: noWrite } };
  assert.equal(await personalConnectionMethod(noLock, target), undefined);
  const keys = { ...setup, personalKeys: dependencies };
  assert.equal(await personalConnectionMethod(keys, target), 'key');
}

/** Reject incomplete or mismatched sign-in settings without falling back to keys. */
async function oauthSupport()
{
  let settings: Awaited<ReturnType<OAuthConfigurationLoader>> = oauth;
  /** Read the current settings after each deliberate configuration fault. */
  function loadOAuthConfiguration()
  {
    return Promise.resolve(settings);
  }
  const keyOnly = { ...setup, personalKeys: dependencies, loadOAuthConfiguration };
  assert.equal(await personalConnectionMethod(keyOnly, target), undefined);
  const both = { ...keyOnly, personalOAuth: dependencies };
  assert.equal(await personalConnectionMethod(both, target), 'oauth');
  for (const change of [{ connectionId: 'old' }, { serverId: 'other' },
    { redirectUri: 'https://other.example.test/' }, { tokenEndpoint: undefined },
    { tokenEndpoint: 'http://issuer.example.test/token' },
    { identityVerification: undefined }, { endpointDigest: 'b'.repeat(64) },
    { policyRevision: 2 }, { toolScopes: {} }, { toolScopes: { write: [] } },
    { issuer: 'http://issuer.example.test' }, { consentEndpoint: 'bad' }]) {
    settings = { ...oauth, ...change };
    assert.equal(await personalConnectionMethod(both, target), undefined);
  }
  settings = undefined;
  assert.equal(await personalConnectionMethod(both, target), 'key');
}

/** Keep setup and assistant consent failures distinct in chat. */
async function chatHints()
{
  const server = { ...target, serverInfo: { name: 'Orders', version: '1' } };
  const displayed = { serverId: server.serverId, name: server.serverInfo.name };
  const missing = await personalConnectionHint(setup, server);
  const checked = personalConnectionNeedsSchema.parse({ rows: [missing] });
  assert.deepEqual(checked.rows, [{ ...displayed, reason: AccountHint.Setup }]);
  const keys = { ...setup, personalKeys: dependencies };
  const ready = await personalConnectionHint(keys, server);
  assert.deepEqual(ready, displayed);
  const blocked = await personalConnectionHint(setup, server, AccountHint.Withheld);
  assert.deepEqual(blocked, { ...displayed, reason: AccountHint.Setup });
  const withheld = await personalConnectionHint(keys, server, AccountHint.Withheld);
  assert.deepEqual(withheld, { ...displayed, reason: AccountHint.Withheld });
}

/** Check a malformed configuration cannot disable unrelated accounts. */
async function isolatedConfiguration()
{
  const directory = await mkdtemp(join(tmpdir(), 'connection-test-'));
  try {
    const file = join(directory, 'configuration.json');
    await writeFile(file, JSON.stringify({ invalid: { secret: 'private-canary' }, orders: oauth }));
    const options = { ...setup, personalKeys: dependencies, personalOAuth: dependencies,
      loadOAuthConfiguration: oauthConfigurationFromFile(file) };
    const broken = { ...target, serverId: 'invalid' };
    assert.equal(await personalConnectionMethod(options, broken), undefined);
    const hint = await personalConnectionHint(options, broken);
    assert.deepEqual(hint, { serverId: 'invalid', name: 'invalid', reason: AccountHint.Setup });
    assert.equal(await personalConnectionMethod(options, target), 'oauth');
    assert.deepEqual(await personalConnectionHint(options, target), { serverId: 'orders', name: 'orders' });
    assert.equal(await personalConnectionMethod(options, { ...target, serverId: 'other' }), 'key');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
it('isolates a malformed OAuth record without offering a key or losing other apps', isolatedConfiguration);

it('offers connection only after setup and keeps assistant consent private', chatHints);

/** Reject contradictory account status and setup advice. */
function replyShape()
{
  const row = { serverId: 'orders', name: 'Orders', status: AccountHint.Unavailable,
    setupRequired: true, canManageConnection: true };
  const reply = { rows: [row] };
  assert.deepEqual(myToolsSchema.parse(reply), reply);
  const contradictory = { rows: [{ ...row, status: AccountHint.NeedsAccount }] };
  assert.equal(myToolsSchema.safeParse(contradictory).success, false);
}

it('only offers key entry when the server can stage a key', keySupport);
it('never replaces a configured sign-in with a key form when setup is incomplete', oauthSupport);
it('reserves the setup flag for unavailable tools and allows managing saved profiles', replyShape);

/** Keep private attempts in sign-in and old token retention in renewal. */
function providerPermissions()
{
  type Store = ReturnType<typeof connectionCustody>;
  type Options = NonNullable<Parameters<typeof registerPersonalOAuthRoutes>[2]>;
  type Provider = NonNullable<Options['personalOAuth']>;
  type SignIn = Pick<Store, 'prepareAttempt' | 'readAttempt' | 'recover' | 'claimSend' | 'stage'>;
  const signIn = expectTypeOf<Provider['custody']>();
  signIn.toEqualTypeOf<SignIn>();
  const keyForm = expectTypeOf<keyof NonNullable<Options['personalKeys']>>();
  keyForm.toEqualTypeOf<'db'>();

  type Refresh = Parameters<typeof personalOAuthRefresh>[0];
  type Renewal = Pick<Store, 'readAttempt' | 'recover' | 'claimSend' | 'stage' | 'retire'
    | 'hasRefreshMaterial' | 'readRefreshMaterial' | 'readRevocationMaterial'>;
  const renewal = expectTypeOf<Refresh['custody']>();
  renewal.toEqualTypeOf<Renewal>();
}
it('keeps OAuth sign-in separate from token renewal and key submission', providerPermissions);
