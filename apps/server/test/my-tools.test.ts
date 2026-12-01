import { z } from 'zod';
import { personalToolPermissionsSchema } from '@opencrane/protocol';
import { randomUUID } from 'node:crypto';
import { changeConnectionSelection, savePersonalKey } from '@opencrane/models';
import { createLogger } from '@opencrane/observability';
import { connectMcpCatalogue, connectionProfiles, personalToolPermissions, ProjectionRunner } from '@opencrane/projections';
import { expect, it, onTestFinished } from 'vitest';
import { buildServer } from '../src/server.ts';
import { integrationSessionHeaders } from './support/integration-session.ts';
import { personalKeyFixture } from './support/personal-key.ts';
import { testAuthConfig } from './support/test-auth-config.ts';

const receiptSchema = z.object({ sequence: z.int().positive() });

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const headers = integrationSessionHeaders(config);

async function listFixture(mode: 'personal' | 'none') {
  const setup = await personalKeyFixture();
  const policy = await setup.publish(mode);
  await setup.project();
  await setup.grant('alice');

  if (!setup.databaseUrl) throw new Error('Missing fixture database URL');
  const catalogue = connectMcpCatalogue(setup.databaseUrl);
  onTestFinished(catalogue.close);
  const logger = createLogger('my-tools-test', { level: 'silent' });
  const profiles = new ProjectionRunner(setup.db, setup.nats.reader, logger);
  await profiles.initialise(connectionProfiles);
  await profiles.initialise(personalToolPermissions);
  function memberId(_silo: string, _issuer: string, subject: string) {
    return Promise.resolve(subject);
  }
  const memberReads = { silo: 'test', binding: setup.binding, store: setup.nats.store,
    db: setup.db, feed: { memberId } };
  const app = buildServer(config, { memberReads, integrations: { ...memberReads, catalogue } });
  async function closeApp() {
    await app.close();
  }
  onTestFinished(closeApp);

  async function status(member: string, state: string, canManageConnection: boolean) {
    const reply = await app.inject({ url: '/api/my/tools', headers: headers(member) });
    expect(reply.statusCode, reply.body).toBe(200);
    expect(reply.headers['cache-control']).toBe('no-store');
    expect(reply.json()).toEqual({ rows: [{
      serverId: setup.serverId, name: 'OpenCrane demo', status: state, canManageConnection,
    }] });
  }

  return { setup, policy, app, profiles, status };
}

async function memberToolList() {
  const { setup, policy, app, profiles, status } = await listFixture('personal');
  const url = '/api/my/tools';
  const anonymous = await app.inject({ url });
  expect(anonymous.statusCode).toBe(401);
  const wrongOrganisation = await app.inject({ url, headers: headers('alice', 'foreign') });
  expect(wrongOrganisation.statusCode).toBe(403);
  const inactive = await app.inject({ url, headers: headers('missing') });
  expect(inactive.statusCode).toBe(403);
  const otherMemberQuery = await app.inject({ url: url + '?memberId=alice', headers: headers('bob') });
  expect(otherMemberQuery.statusCode).toBe(400);
  const adminRead = await app.inject({ url: '/api/org/integrations', headers: headers('alice') });
  expect(adminRead.statusCode).toBe(403);

  await status('bob', 'unavailable', false);
  await status('alice', 'needs_account', true);
  await selectVerifiedKey(setup, policy.connectionId!);
  await profiles.run(connectionProfiles);
  await status('alice', 'ready', true);
  await setup.grant('bob');
  await status('bob', 'needs_account', true);
  await setup.grant('alice', 'member', 'revoke');
  await status('alice', 'unavailable', true);
}

async function selectVerifiedKey(setup: Awaited<ReturnType<typeof personalKeyFixture>>,
  connectionId: string) {
  function stage() {
    return Promise.resolve({ status: 'staged' as const, identity: {
      reference: 'fixture', uid: 'fixture', resourceVersion: '1',
    } });
  }
  const dependencies = { custody: { stage }, db: setup.db, network: setup.remote.network };
  const command = { action: 'create' as const, serverId: setup.serverId, connectionId,
    profileId: 'personal', changeRef: randomUUID(), expectedSequence: 0,
    expectedGeneration: 0, appendUntil: Date.now() + 60_000 };
  const input = { command, material: setup.accounts[0].key };
  const saved = await savePersonalKey(setup.nats.store, setup.binding, 'alice', dependencies, input);
  const selection = { action: 'select' as const, serverId: setup.serverId, connectionId,
    profileId: 'personal', profileRevision: saved.sequence, expectedSequence: 0,
    changeRef: randomUUID() };
  await changeConnectionSelection(setup.nats.store, setup.binding, 'alice', selection);
}

it('lists only the signed-in member’s access and connection status', memberToolList, 120_000);

async function noAccountNeeded() {
  const { status } = await listFixture('none');
  await status('alice', 'ready', false);
  await status('bob', 'unavailable', false);
}

it('marks granted tools as ready when no account is needed', noAccountNeeded, 120_000);

async function ownToolChoices() {
  const { setup, app, profiles } = await listFixture('none');
  const url = `/api/my/tools/${setup.serverId}/permissions`;
  const toolName = setup.before.catalogue!.tools![0]!.name;
  const anonymous = await app.inject({ url });
  expect(anonymous.statusCode).toBe(401);
  const withoutGrant = await app.inject({ url, headers: headers('bob') });
  expect(withoutGrant.statusCode).toBe(403);
  const initial = await app.inject({ url, headers: headers('alice') });
  expect(initial.statusCode, initial.body).toBe(200);
  expect(personalToolPermissionsSchema.parse(initial.json()).rows).toContainEqual({ toolName, mode: null, sequence: 0 });
  const ownHeaders = { ...headers('alice'), origin: new URL(config.redirectUri).origin };
  const otherHeaders = { ...headers('bob'), origin: new URL(config.redirectUri).origin };
  const payload = { toolName, mode: 'block', expectedSequence: 0, commandId: randomUUID() };
  const wrongOrigin = await app.inject({ method: 'POST', url, headers: headers('alice'), payload });
  expect(wrongOrigin.statusCode).toBe(403);
  const saved = await app.inject({ method: 'POST', url, headers: ownHeaders, payload });
  expect(saved.statusCode, saved.body).toBe(200);
  expect(saved.json()).toMatchObject({ status: 'appended' });
  await profiles.run(personalToolPermissions);
  const reloaded = await app.inject({ url, headers: headers('alice') });
  expect(personalToolPermissionsSchema.parse(reloaded.json()).rows).toContainEqual({ toolName, mode: 'block',
    sequence: receiptSchema.parse(saved.json()).sequence });
  await setup.grant('bob');
  const other = await app.inject({ url, headers: headers('bob') });
  expect(personalToolPermissionsSchema.parse(other.json()).rows).toContainEqual({ toolName, mode: null, sequence: 0 });
  const snoop = await app.inject({ url: `${url}?memberId=alice`, headers: headers('bob') });
  expect(snoop.statusCode).toBe(400);
  const overwrite = await app.inject({ method: 'POST', url, headers: otherHeaders,
    payload: { ...payload, memberId: 'alice' } });
  expect(overwrite.statusCode).toBe(400);
  const ask = { ...payload, mode: 'ask', expectedSequence: receiptSchema.parse(saved.json()).sequence,
    commandId: randomUUID() };
  const changed = await app.inject({ method: 'POST', url, headers: ownHeaders, payload: ask });
  expect(changed.statusCode, changed.body).toBe(200);
  await profiles.run(personalToolPermissions);
  const final = await app.inject({ url, headers: headers('alice') });
  expect(personalToolPermissionsSchema.parse(final.json()).rows).toContainEqual({ toolName, mode: 'ask',
    sequence: receiptSchema.parse(changed.json()).sequence });
  const stalePayload = { ...payload, commandId: randomUUID() };
  const stale = await app.inject({ method: 'POST', url, headers: ownHeaders, payload: stalePayload });
  expect(stale.statusCode).toBe(409);
}

it('saves only the signed-in person’s Block or Ask choice', ownToolChoices, 120_000);
