import { z } from 'zod';
import { personalToolChoiceSchema, personalToolPermissionsSchema } from '@opencrane/protocol-tools-permissions';
import { randomUUID } from 'node:crypto';
import { changeConnectionSelection } from '@opencrane/models/connection-selection';
import { savePersonalKey } from '@opencrane/tools-credentials-personal/save';
import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { connectMcpCatalogue } from '@opencrane/projections/postgres';
import { connectionProfiles } from '@opencrane/projections/connection-profiles';
import { personalToolPermissions } from '@opencrane/projections/tool-permissions';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { expect, it, onTestFinished, vi } from 'vitest';
import { buildServer } from '../../../src/server.ts';
import { integrationSessionHeaders } from '../../support/tools/integration-session.ts';
import { personalKeyFixture } from '../../support/connections/personal-key.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

const receiptSchema = z.object({ sequence: z.int().positive() });

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const headers = integrationSessionHeaders(config);

async function listFixture(mode: 'personal' | 'none', supportKeys = true) {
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
    db: setup.db, feed: { memberId },
    ...(supportKeys ? { personalKeys: keyDependencies(setup) } : {}) };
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
  await checkConsent(app, setup, true);
  await setup.grant('bob');
  await status('bob', 'needs_account', true);
  await setup.grant('alice', 'member', 'revoke');
  await status('alice', 'unavailable', true);
}

function keyDependencies(setup: Awaited<ReturnType<typeof personalKeyFixture>>) {
  function stage() {
    return Promise.resolve({ status: 'staged' as const, identity: {
      reference: 'fixture', uid: 'fixture', resourceVersion: '1',
    } });
  }
  return { custody: { stage }, db: setup.db, network: setup.remote.network };
}

async function selectVerifiedKey(setup: Awaited<ReturnType<typeof personalKeyFixture>>,
  connectionId: string) {
  const dependencies = keyDependencies(setup);
  const command = { action: 'create' as const, serverId: setup.serverId, connectionId,
    profileId: 'personal', changeRef: randomUUID(), expectedSequence: 0,
    expectedGeneration: 0, appendUntil: Date.now() + 60_000 };
  const input = { command, material: setup.accounts[0].key };
  const saved = await savePersonalKey(setup.nats.store, setup.binding, 'alice', dependencies, input);
  const selection = { action: 'select' as const, serverId: setup.serverId, connectionId,
    profileId: 'personal', profileRevision: saved.sequence, expectedSequence: 0,
    changeRef: randomUUID(), allowedAssistantIds: [] };
  await changeConnectionSelection(setup.nats.store, setup.binding, 'alice', selection);
}

it('lists only the signed-in member’s access and connection status', memberToolList, 120_000);

async function setupMissing() {
  const { app, profiles, setup, policy, status } = await listFixture('personal', false);
  await status('bob', 'unavailable', false);
  const alice = headers('alice');
  async function check(canManageConnection: boolean) {
    const list = await app.inject({ url: '/api/my/tools', headers: alice });
    expect(list.json()).toEqual({ rows: [{ name: 'OpenCrane demo', serverId: setup.serverId,
      status: 'unavailable', setupRequired: true, canManageConnection }] });
    const url = `/api/my/tools/${setup.serverId}/connection`;
    const connection = await app.inject({ url, headers: alice });
    expect(connection.statusCode).toBe(503);
    expect(connection.json()).toEqual({ status: 'unavailable', reason: 'unavailable' });
  }
  await check(false);
  await selectVerifiedKey(setup, policy.connectionId!);
  await profiles.run(connectionProfiles);
  await check(true);
  await checkConsent(app, setup, false);
}

async function checkConsent(app: ReturnType<typeof buildServer>,
  setup: Awaited<ReturnType<typeof personalKeyFixture>>, enabled: boolean) {
  const { serverId } = setup;
  const assistant = envelope('test', 'assistant-assistant', 'assistant.created', {
    assistantId: 'assistant', ownerId: 'alice', kind: 'personal',
  });
  await setup.nats.seed([assistant]);
  await setup.auth.handler.handle(assistant, setup.db);
  await setup.grant('assistant', 'assistant');
  const alice = headers('alice');
  const needs = await app.inject({ url: '/api/my/tools/needs?assistantId=assistant', headers: alice });
  expect(needs.statusCode, needs.body).toBe(200);
  const reason = enabled ? 'assistant_not_allowed' : 'setup_required';
  expect(needs.json()).toEqual({ rows: [{ serverId, name: 'OpenCrane demo', reason }] });
  const url = `/api/my/tools/${serverId}/connection`;
  const connection = await app.inject({ url, headers: alice });
  expect(connection.statusCode).toBe(enabled ? 200 : 503);
  if (enabled) {
    expect(connection.json()).toMatchObject({ selectedProfileId: 'personal', allowedAssistantIds: [] });
  }
}
it('keeps saved accounts reachable without offering an unusable key form', setupMissing, 120_000);

async function noAccountNeeded() {
  const { status } = await listFixture('none');
  await status('alice', 'ready', false);
  await status('bob', 'unavailable', false);
}

it('marks granted tools as ready when no account is needed', noAccountNeeded, 120_000);

/**
 * An invalid change and an invalid query both return 400.
 * Check which validator ran so a change in the order cannot hide behind the same status.
 */
async function _checkChoiceInputOrder()
{
  const { setup, app } = await listFixture('none');
  const url = `/api/my/tools/${setup.serverId}/permissions`;
  const payload = { toolName: '', mode: 'block' };
  const withoutOrigin = { method: 'POST' as const, url, headers: headers('alice'), payload };
  const origin = new URL(config.redirectUri).origin;
  const withOrigin = { ...withoutOrigin, headers: { ...withoutOrigin.headers, origin } };
  const extraQuery = { ...withOrigin, url: `${url}?memberId=bob` };
  const invalid = { status: 'refused', reason: 'invalid_input' };
  const checked = vi.spyOn(personalToolChoiceSchema, 'parse');

  try
  {
    const missingOrigin = await app.inject(withoutOrigin);
    expect(missingOrigin.statusCode).toBe(403);
    expect(checked).not.toHaveBeenCalled();

    const badQueryAndBody = await app.inject(extraQuery);
    expect(badQueryAndBody.statusCode).toBe(400);
    expect(badQueryAndBody.json()).toEqual(invalid);
    expect(checked).not.toHaveBeenCalled();

    const badBody = await app.inject(withOrigin);
    expect(badBody.statusCode).toBe(400);
    expect(badBody.json()).toEqual(invalid);
    expect(checked).toHaveBeenCalledOnce();
  }
  finally
  {
    checked.mockRestore();
  }
}

it('checks the origin and empty query before reading a personal tool choice',
  _checkChoiceInputOrder, 120_000);

async function ownToolChoices() {
  const { setup, app, profiles } = await listFixture('none');
  const url = `/api/my/tools/${setup.serverId}/permissions`;
  const toolName = setup.before.catalogue!.tools![0]!.name;
  const anonymousRequest = { url };
  const anonymous = await app.inject(anonymousRequest);
  expect(anonymous.statusCode).toBe(401);
  const otherRequest = { url, headers: headers('bob') };
  const withoutGrant = await app.inject(otherRequest);
  expect(withoutGrant.statusCode).toBe(403);
  const ownRequest = { url, headers: headers('alice') };
  const initial = await app.inject(ownRequest);
  expect(initial.statusCode, initial.body).toBe(200);
  const initialChoices = personalToolPermissionsSchema.parse(initial.json());
  const defaultChoice = { toolName, mode: null, sequence: 0 };
  expect(initialChoices.rows).toContainEqual(defaultChoice);
  const ownHeaders = { ...headers('alice'), origin: new URL(config.redirectUri).origin };
  const otherHeaders = { ...headers('bob'), origin: new URL(config.redirectUri).origin };
  const payload = { toolName, mode: 'block', expectedSequence: 0, commandId: randomUUID() };
  const wrongOriginRequest = { method: 'POST' as const, ...ownRequest, payload };
  const wrongOrigin = await app.inject(wrongOriginRequest);
  expect(wrongOrigin.statusCode).toBe(403);
  const saveRequest = { method: 'POST' as const, url, headers: ownHeaders, payload };
  const saved = await app.inject(saveRequest);
  expect(saved.statusCode, saved.body).toBe(200);
  const expectedSave = { status: 'appended' };
  expect(saved.json()).toMatchObject(expectedSave);
  await profiles.run(personalToolPermissions);
  const reloaded = await app.inject(ownRequest);
  const reloadedChoices = personalToolPermissionsSchema.parse(reloaded.json());
  const savedReceipt = receiptSchema.parse(saved.json());
  const blockedChoice = { toolName, mode: 'block', sequence: savedReceipt.sequence };
  expect(reloadedChoices.rows).toContainEqual(blockedChoice);
  await setup.grant('bob');
  const other = await app.inject(otherRequest);
  const otherChoices = personalToolPermissionsSchema.parse(other.json());
  expect(otherChoices.rows).toContainEqual(defaultChoice);
  const snoopRequest = { ...otherRequest, url: `${url}?memberId=alice` };
  const snoop = await app.inject(snoopRequest);
  expect(snoop.statusCode).toBe(400);
  const overwritePayload = { ...payload, memberId: 'alice' };
  const overwriteRequest = { ...saveRequest, headers: otherHeaders, payload: overwritePayload };
  const overwrite = await app.inject(overwriteRequest);
  expect(overwrite.statusCode).toBe(400);
  const ownOtherChoice = { ...payload, mode: 'ask', commandId: randomUUID() };
  const otherSave = { ...saveRequest, headers: otherHeaders, payload: ownOtherChoice };
  const otherSaved = await app.inject(otherSave);
  expect(otherSaved.statusCode, otherSaved.body).toBe(200);
  await profiles.run(personalToolPermissions);
  const stillBlocked = await app.inject(ownRequest);
  const stillOwnChoices = personalToolPermissionsSchema.parse(stillBlocked.json());
  expect(stillOwnChoices.rows).toContainEqual(blockedChoice);
  const ask = { ...payload, mode: 'ask', expectedSequence: savedReceipt.sequence,
    commandId: randomUUID() };
  const askRequest = { ...saveRequest, payload: ask };
  const changed = await app.inject(askRequest);
  expect(changed.statusCode, changed.body).toBe(200);
  await profiles.run(personalToolPermissions);
  const final = await app.inject(ownRequest);
  const finalChoices = personalToolPermissionsSchema.parse(final.json());
  const changedReceipt = receiptSchema.parse(changed.json());
  const askChoice = { toolName, mode: 'ask', sequence: changedReceipt.sequence };
  expect(finalChoices.rows).toContainEqual(askChoice);
  const stalePayload = { ...payload, commandId: randomUUID() };
  const staleRequest = { ...saveRequest, payload: stalePayload };
  const stale = await app.inject(staleRequest);
  expect(stale.statusCode).toBe(409);
}

it('saves only the signed-in person’s Block or Ask choice', ownToolChoices, 120_000);

async function savedAllowChoice() {
  const { setup, app, profiles } = await listFixture('none');
  const url = `/api/my/tools/${setup.serverId}/permissions`;
  const toolName = setup.before.catalogue!.tools![0]!.name;
  const ownHeaders = { ...headers('alice'), origin: new URL(config.redirectUri).origin };
  let expectedSequence = 0;
  for (const mode of ['ask', 'allow', 'block']) {
    const payload = { toolName, mode, expectedSequence, commandId: randomUUID() };
    const request = { method: 'POST' as const, url, headers: ownHeaders, payload };
    const saved = await app.inject(request);
    expect(saved.statusCode, saved.body).toBe(200);
    expectedSequence = receiptSchema.parse(saved.json()).sequence;
    await profiles.run(personalToolPermissions);
    const ownRequest = { url, headers: headers('alice') };
    const loaded = await app.inject(ownRequest);
    const choices = personalToolPermissionsSchema.parse(loaded.json());
    const expectedChoice = { toolName, mode, sequence: expectedSequence };
    expect(choices.rows).toContainEqual(expectedChoice);
  }
}

it('shows saved Allow in personal settings and lets Ask or Block replace it',
  savedAllowChoice, 120_000);
