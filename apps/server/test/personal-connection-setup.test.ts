import { expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { oauthConfigurationFromFile } from '@opencrane/tools-accounts/configuration';
import type { OAuthConfigurationLoader } from '@opencrane/models/oauth-selection';
import { envelope } from '@opencrane/event-store/model-event';
import { connectionCustody } from '@opencrane/secrets/connection-custody';
import { emptyToolPolicy } from '@opencrane/projections/tool-policy';
import {
  myToolsSchema,
  personalConnectionNeedsSchema,
} from '@opencrane/protocol/personal-connections';
import { personalConnectionHint } from '@opencrane/tools-accounts/testing/needs';
import { personalConnectionMethod } from '@opencrane/tools-accounts/personal/setup';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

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

function readCatalogue() {
  const policy = emptyToolPolicy();
  const tool = { name: 'read', revision: 'a'.repeat(64), reviewed: true, readOnly: true,
    suggestion: 'allow' as const, mode: 'allow' as const };
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const review = { ...policy, ...target, policyRevision: 1, published: true,
    accountMode: 'personal' as const, identityTool: tool.name, tools: [tool], expiresAt };
  const registration = { serverId: target.serverId, kind: 'remote', locator, registeredBy: 'admin' };
  const event = envelope('test', 'mcp-orders', 'mcp.server_registered', registration);
  return Promise.resolve({ policy: review, registration: { sequence: 1, event } });
}
const setup = { config, readCatalogue };

function noWrite(): never {
  throw new Error('A settings read must not start a connection');
}
const keyring = { currentKeyId: 'test', keys: { test: Buffer.alloc(32, 7) } };
const custody = connectionCustody('http://127.0.0.1:1', 'custody', keyring, '/unused');
const dependencies = { custody, db: { lock: noWrite } };

async function keySupport() {
  expect(await personalConnectionMethod(setup, target)).toBeUndefined();
  const noLock = { ...setup, personalKeys: { custody, db: {} } };
  expect(await personalConnectionMethod(noLock, target)).toBeUndefined();
  const keys = { ...setup, personalKeys: dependencies };
  expect(await personalConnectionMethod(keys, target)).toBe('key');
}

async function oauthSupport() {
  let settings: Awaited<ReturnType<OAuthConfigurationLoader>> = oauth;
  function loadOAuthConfiguration() {
    return Promise.resolve(settings);
  }
  const keyOnly = { ...setup, personalKeys: dependencies, loadOAuthConfiguration };
  expect(await personalConnectionMethod(keyOnly, target)).toBeUndefined();
  const both = { ...keyOnly, personalOAuth: dependencies };
  expect(await personalConnectionMethod(both, target)).toBe('oauth');
  for (const change of [{ connectionId: 'old' }, { serverId: 'other' },
    { redirectUri: 'https://other.example.test/' }, { tokenEndpoint: undefined },
    { tokenEndpoint: 'http://issuer.example.test/token' },
    { identityVerification: undefined }, { endpointDigest: 'b'.repeat(64) },
    { policyRevision: 2 }, { toolScopes: {} }, { toolScopes: { write: [] } },
    { issuer: 'http://issuer.example.test' }, { consentEndpoint: 'bad' }]) {
    settings = { ...oauth, ...change };
    expect(await personalConnectionMethod(both, target)).toBeUndefined();
  }
  settings = undefined;
  expect(await personalConnectionMethod(both, target)).toBe('key');
}

async function chatHints() {
  const server = { ...target, serverInfo: { name: 'Orders', version: '1' } };
  const displayed = { serverId: server.serverId, name: server.serverInfo.name };
  const missing = await personalConnectionHint(setup, server);
  const checked = personalConnectionNeedsSchema.parse({ rows: [missing] });
  expect(checked.rows).toEqual([{ ...displayed, reason: 'setup_required' }]);
  const keys = { ...setup, personalKeys: dependencies };
  const ready = await personalConnectionHint(keys, server);
  expect(ready).toEqual(displayed);
  const blocked = await personalConnectionHint(setup, server, 'assistant_not_allowed');
  expect(blocked).toEqual({ ...displayed, reason: 'setup_required' });
  const withheld = await personalConnectionHint(keys, server, 'assistant_not_allowed');
  expect(withheld).toEqual({ ...displayed, reason: 'assistant_not_allowed' });
}

async function isolatedConfiguration() {
  const directory = await mkdtemp(join(tmpdir(), 'connection-test-'));
  try {
    const file = join(directory, 'configuration.json');
    await writeFile(file, JSON.stringify({ invalid: { secret: 'private-canary' }, orders: oauth }));
    const options = { ...setup, personalKeys: dependencies, personalOAuth: dependencies,
      loadOAuthConfiguration: oauthConfigurationFromFile(file) };
    const broken = { ...target, serverId: 'invalid' };
    expect(await personalConnectionMethod(options, broken)).toBeUndefined();
    const hint = await personalConnectionHint(options, broken);
    expect(hint).toEqual({ serverId: 'invalid', name: 'invalid', reason: 'setup_required' });
    expect(await personalConnectionMethod(options, target)).toBe('oauth');
    expect(await personalConnectionHint(options, target)).toEqual({ serverId: 'orders', name: 'orders' });
    expect(await personalConnectionMethod(options, { ...target, serverId: 'other' })).toBe('key');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
it('isolates a malformed OAuth record without offering a key or losing other apps', isolatedConfiguration);

it('offers connection only after setup and keeps assistant consent private', chatHints);

function replyShape() {
  const row = { serverId: 'orders', name: 'Orders', status: 'unavailable',
    setupRequired: true, canManageConnection: true };
  const reply = { rows: [row] };
  expect(myToolsSchema.parse(reply)).toEqual(reply);
  const contradictory = { rows: [{ ...row, status: 'needs_account' }] };
  expect(myToolsSchema.safeParse(contradictory).success).toBe(false);
}

it('only offers key entry when the server can stage a key', keySupport);
it('never replaces a configured sign-in with a key form when setup is incomplete', oauthSupport);
it('reserves the setup flag for unavailable tools and allows managing saved profiles', replyShape);
