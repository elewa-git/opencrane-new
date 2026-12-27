/** @file Check each member’s tool access, profile selection and permission changes over HTTP. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { envelope } from '@opencrane/event-store/model-event';
import { changeConnectionSelection } from '@opencrane/models/connection-selection';
import { createLogger } from '@opencrane/observability';
import { connectionProfiles } from '@opencrane/projections-connections-profiles';
import { connectMcpCatalogue } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { personalToolPermissions } from '@opencrane/projections/tool-permissions';
import {
  myToolsSchema,
  personalConnectionNeedsSchema,
  personalConnectionSettingsSchema,
} from '@opencrane/protocol-tools-personal';
import type { MyTool } from '@opencrane/protocol-tools-personal/types';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import {
  personalToolChoiceSchema, personalToolPermissionsSchema,
} from '@opencrane/protocol-tools-permissions';
import type { PersonalToolPermission } from '@opencrane/protocol-tools-permissions/types';
import { savePersonalKey } from '@opencrane/tools-credentials-personal/save';

import { accountRoutes } from '../../../src/runtime/account-settings.ts';
import { buildServer } from '../../../src/server.ts';
import {
  AccountCommand, AccountHint, AccountReview, keySaveWindowMs, stagedKey,
} from '../../connections/account-examples.ts';
import {
  AccessRole, ActorId, AssistantKind, HttpMethod, SharedEvent, WorkStatus,
} from '../../conversations/examples.ts';
import { personalKeyFixture } from '../../support/connections/personal-key.ts';
import { integrationSessionHeaders } from '../../support/tools/integration-session.ts';
import { readFailure } from '../integrations/support/access-replies.ts';
import { IntegrationExample } from '../integrations/support/examples.ts';

type Setup = Awaited<ReturnType<typeof personalKeyFixture>>;
type AccountMode = typeof AccountReview.Personal | typeof IntegrationExample.NoAccount;

const fixtureTimeoutMs = 120_000;
const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
const headers = integrationSessionHeaders(config);
const origin = new URL(config.redirectUri).origin;
const toolsPath = '/api/my/tools';
const toolServerName = 'OpenCrane demo';
const ready = 'ready';
const refusedReply = 'refused';
const invalidInput = 'invalid_input';

/** Read a real tool name from discovery so the permission command targets the current review. */
function firstToolName(setup: Setup)
{
  const tool = setup.before.catalogue?.tools?.[0];
  assert.ok(tool);
  return tool.name;
}

/** Compare a single permission without depending on the order of other tools in the list. */
function checkChoice(rows: PersonalToolPermission[], expected: PersonalToolPermission)
{
  const actual = expect(rows);
  actual.toContainEqual(expected);
}

/** Start the member and integration routes with a reviewed catalogue and real projections. */
async function listFixture(mode: AccountMode, supportKeys = true)
{
  const setup = await personalKeyFixture();
  const policy = await setup.publish(mode);
  await setup.project();
  await setup.grant(ActorId.Alice);

  if (!setup.databaseUrl)
    throw new Error('Missing fixture database URL');
  const catalogue = connectMcpCatalogue(setup.databaseUrl);
  onTestFinished(catalogue.close);
  const logger = createLogger('my-tools-test', { level: 'silent' });
  const profiles = new ProjectionRunner(setup.db, setup.nats.reader, logger);
  await profiles.initialise(connectionProfiles);
  await profiles.initialise(personalToolPermissions);

  /** Use the session subject as the candidate member for the access checks. */
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject);
  }
  const membership = {
    silo: 'test', binding: setup.binding, store: setup.nats.store,
    db: setup.db, feed: { memberId },
  };
  const settings = supportKeys ? { ...membership, personalKeys: keyDependencies(setup) } : membership;
  const accounts = accountRoutes(settings);
  const integrations = { ...membership, catalogue };
  const app = buildServer(config, { ...accounts, integrations });

  /** Stop accepting requests before closing the catalogue and stores. */
  async function closeApp()
  {
    await app.close();
  }
  onTestFinished(closeApp);

  /** Check that a private response contains exactly one tool with the expected access. */
  async function status(member: string, state: MyTool['status'], canManageConnection: boolean)
  {
    const reply = await app.inject({ url: toolsPath, headers: headers(member) });
    assert.equal(reply.statusCode, 200, reply.body);
    assert.equal(reply.headers['cache-control'], 'no-store');
    const list = myToolsSchema.parse(reply.json());
    const row = { serverId: setup.serverId, name: toolServerName, status: state, canManageConnection };
    assert.deepEqual(list, { rows: [row] });
  }

  return { setup, policy, app, profiles, status };
}

/** Follow the member’s access from first grant to account setup and revocation. */
async function memberToolList()
{
  const { setup, policy, app, profiles, status } = await listFixture(AccountReview.Personal);
  const url = toolsPath;
  const anonymous = await app.inject({ url });
  assert.equal(anonymous.statusCode, 401);
  const foreign = headers(ActorId.Alice, IntegrationExample.Foreign);
  const wrongOrganisation = await app.inject({ url, headers: foreign });
  assert.equal(wrongOrganisation.statusCode, 403);
  const inactive = await app.inject({ url, headers: headers('missing') });
  assert.equal(inactive.statusCode, 403);
  const otherMember = { url: url + '?memberId=alice', headers: headers(ActorId.Bob) };
  const otherMemberQuery = await app.inject(otherMember);
  assert.equal(otherMemberQuery.statusCode, 400);
  const adminRequest = { url: '/api/org/integrations', headers: headers(ActorId.Alice) };
  const adminRead = await app.inject(adminRequest);
  assert.equal(adminRead.statusCode, 403);

  await status(ActorId.Bob, AccountHint.Unavailable, false);
  await status(ActorId.Alice, AccountHint.NeedsAccount, true);
  assert.ok(policy.connectionId);
  await selectVerifiedKey(setup, policy.connectionId);
  await profiles.run(connectionProfiles);
  await status(ActorId.Alice, ready, true);
  await checkConsent(app, setup, true);
  await setup.grant(ActorId.Bob);
  await status(ActorId.Bob, AccountHint.NeedsAccount, true);
  await setup.grant(ActorId.Alice, AccessRole.Member, IntegrationExample.Revoke);
  await status(ActorId.Alice, AccountHint.Unavailable, true);
}

/** Verify an account through the Gateway and use synthetic references for stored keys. */
function keyDependencies(setup: Setup)
{
  /** Acknowledge a test write without retaining the supplied credential. */
  function stage()
  {
    return Promise.resolve(stagedKey);
  }
  return { custody: { stage }, db: setup.db, verify: setup.verify };
}

/** Save a verified key and choose it for this member without granting assistant access. */
async function selectVerifiedKey(setup: Setup, connectionId: string)
{
  const dependencies = keyDependencies(setup);
  const command = {
    action: AccountCommand.Create, serverId: setup.serverId, connectionId,
    profileId: AccountCommand.Profile, changeRef: randomUUID(), expectedSequence: 0,
    expectedGeneration: 0, appendUntil: Date.now() + keySaveWindowMs,
  };
  const input = { command, material: setup.accounts[0].key };
  const saved = await savePersonalKey(
    setup.nats.store, setup.binding, ActorId.Alice, dependencies, input,
  );
  const selection = {
    action: AccountCommand.Select, serverId: setup.serverId, connectionId,
    profileId: AccountCommand.Profile, profileRevision: saved.sequence, expectedSequence: 0,
    changeRef: randomUUID(), allowedAssistantIds: [],
  };
  await changeConnectionSelection(setup.nats.store, setup.binding, ActorId.Alice, selection);
}

it('lists only the signed-in member’s access and connection status',
  memberToolList, fixtureTimeoutMs);

/** Keep existing profiles manageable when new keys cannot be saved. */
async function setupMissing()
{
  const { app, profiles, setup, policy, status } = await listFixture(AccountReview.Personal, false);
  await status(ActorId.Bob, AccountHint.Unavailable, false);
  const alice = headers(ActorId.Alice);

  /** Verify that the list and connection settings agree about missing setup. */
  async function check(canManageConnection: boolean)
  {
    const list = await app.inject({ url: toolsPath, headers: alice });
    const tools = myToolsSchema.parse(list.json());
    const row = {
      name: toolServerName, serverId: setup.serverId,
      status: AccountHint.Unavailable, setupRequired: true, canManageConnection,
    };
    assert.deepEqual(tools, { rows: [row] });
    const url = `/api/my/tools/${setup.serverId}/connection`;
    const connection = await app.inject({ url, headers: alice });
    assert.equal(connection.statusCode, 503);
    const unavailable = { status: AccountHint.Unavailable, reason: AccountHint.Unavailable };
    assert.deepEqual(readFailure(connection), unavailable);
  }
  await check(false);
  assert.ok(policy.connectionId);
  await selectVerifiedKey(setup, policy.connectionId);
  await profiles.run(connectionProfiles);
  await check(true);
  await checkConsent(app, setup, false);
}

/** Show the need for assistant consent without offering a key form when setup is missing. */
async function checkConsent(app: ReturnType<typeof buildServer>,
  setup: Setup, enabled: boolean)
{
  const { serverId } = setup;
  const assistantId = IntegrationExample.Assistant;
  const details = { assistantId, ownerId: ActorId.Alice, kind: AssistantKind.Personal };
  const assistant = envelope('test', 'assistant-assistant', SharedEvent.AssistantCreated, details);
  await setup.nats.seed([assistant]);
  await setup.auth.handler.handle(assistant, setup.db);
  await setup.grant(assistantId, IntegrationExample.Assistant);
  const alice = headers(ActorId.Alice);
  const request = { url: '/api/my/tools/needs?assistantId=assistant', headers: alice };
  const needs = await app.inject(request);
  assert.equal(needs.statusCode, 200, needs.body);
  const reason = enabled ? AccountHint.Withheld : AccountHint.Setup;
  const notices = personalConnectionNeedsSchema.parse(needs.json());
  assert.deepEqual(notices, { rows: [{ serverId, name: toolServerName, reason }] });
  const url = `/api/my/tools/${serverId}/connection`;
  const connection = await app.inject({ url, headers: alice });
  assert.equal(connection.statusCode, enabled ? 200 : 503);
  if (enabled)
  {
    const settings = personalConnectionSettingsSchema.parse(connection.json());
    assert.equal(settings.selectedProfileId, AccountCommand.Profile);
    assert.deepEqual(settings.allowedAssistantIds, []);
  }
}

it('keeps saved accounts reachable without offering an unusable key form',
  setupMissing, fixtureTimeoutMs);

/** Require a grant even when the server needs no external account. */
async function noAccountNeeded()
{
  const { status } = await listFixture(IntegrationExample.NoAccount);
  await status(ActorId.Alice, ready, false);
  await status(ActorId.Bob, AccountHint.Unavailable, false);
}

it('marks granted tools as ready when no account is needed', noAccountNeeded, fixtureTimeoutMs);

/**
 * An invalid change and an invalid query both return 400.
 * Check which validator ran so a change in the order cannot hide behind the same status.
 */
async function checkChoiceInputOrder()
{
  const { setup, app } = await listFixture(IntegrationExample.NoAccount);
  const url = `/api/my/tools/${setup.serverId}/permissions`;
  const payload = { toolName: '', mode: IntegrationExample.Block };
  const withoutOrigin = { method: HttpMethod.Write, url, headers: headers(ActorId.Alice), payload };
  const withOrigin = { ...withoutOrigin, headers: { ...withoutOrigin.headers, origin } };
  const extraQuery = { ...withOrigin, url: `${url}?memberId=bob` };
  const invalid = { status: refusedReply, reason: invalidInput };
  const checked = vi.spyOn(personalToolChoiceSchema, 'parse');

  try
  {
    const missingOrigin = await app.inject(withoutOrigin);
    assert.equal(missingOrigin.statusCode, 403);
    assert.equal(checked.mock.calls.length, 0);

    const badQueryAndBody = await app.inject(extraQuery);
    assert.equal(badQueryAndBody.statusCode, 400);
    assert.deepEqual(readFailure(badQueryAndBody), invalid);
    assert.equal(checked.mock.calls.length, 0);

    const badBody = await app.inject(withOrigin);
    assert.equal(badBody.statusCode, 400);
    assert.deepEqual(readFailure(badBody), invalid);
    assert.equal(checked.mock.calls.length, 1);
  }
  finally
  {
    checked.mockRestore();
  }
}

it('checks the origin and empty query before reading a personal tool choice',
  checkChoiceInputOrder, fixtureTimeoutMs);

/** Keep each member’s preference private and reject a write based on an old position. */
async function ownToolChoices()
{
  const { setup, app, profiles } = await listFixture(IntegrationExample.NoAccount);
  const url = `/api/my/tools/${setup.serverId}/permissions`;
  const toolName = firstToolName(setup);
  const anonymousRequest = { url };
  const anonymous = await app.inject(anonymousRequest);
  assert.equal(anonymous.statusCode, 401);
  const otherRequest = { url, headers: headers(ActorId.Bob) };
  const withoutGrant = await app.inject(otherRequest);
  assert.equal(withoutGrant.statusCode, 403);
  const ownRequest = { url, headers: headers(ActorId.Alice) };
  const initial = await app.inject(ownRequest);
  assert.equal(initial.statusCode, 200, initial.body);
  const initialChoices = personalToolPermissionsSchema.parse(initial.json());
  const defaultChoice = { toolName, mode: null, sequence: 0 };
  checkChoice(initialChoices.rows, defaultChoice);
  const ownHeaders = { ...headers(ActorId.Alice), origin };
  const otherHeaders = { ...headers(ActorId.Bob), origin };
  const payload = {
    toolName, mode: IntegrationExample.Block, expectedSequence: 0, commandId: randomUUID(),
  };
  const wrongOriginRequest = { method: HttpMethod.Write, ...ownRequest, payload };
  const wrongOrigin = await app.inject(wrongOriginRequest);
  assert.equal(wrongOrigin.statusCode, 403);
  const saveRequest = { method: HttpMethod.Write, url, headers: ownHeaders, payload };
  const saved = await app.inject(saveRequest);
  assert.equal(saved.statusCode, 200, saved.body);
  const savedReceipt = appendReceiptSchema.parse(saved.json());
  assert.equal(savedReceipt.status, WorkStatus.Appended);
  await profiles.run(personalToolPermissions);
  const reloaded = await app.inject(ownRequest);
  const reloadedChoices = personalToolPermissionsSchema.parse(reloaded.json());
  const blockedChoice = { toolName, mode: IntegrationExample.Block, sequence: savedReceipt.sequence };
  checkChoice(reloadedChoices.rows, blockedChoice);
  await setup.grant(ActorId.Bob);
  const other = await app.inject(otherRequest);
  const otherChoices = personalToolPermissionsSchema.parse(other.json());
  checkChoice(otherChoices.rows, defaultChoice);
  const snoopRequest = { ...otherRequest, url: `${url}?memberId=alice` };
  const snoop = await app.inject(snoopRequest);
  assert.equal(snoop.statusCode, 400);
  const overwritePayload = { ...payload, memberId: ActorId.Alice };
  const overwriteRequest = { ...saveRequest, headers: otherHeaders, payload: overwritePayload };
  const overwrite = await app.inject(overwriteRequest);
  assert.equal(overwrite.statusCode, 400);
  const ownOtherChoice = { ...payload, mode: IntegrationExample.Ask, commandId: randomUUID() };
  const otherSave = { ...saveRequest, headers: otherHeaders, payload: ownOtherChoice };
  const otherSaved = await app.inject(otherSave);
  assert.equal(otherSaved.statusCode, 200, otherSaved.body);
  await profiles.run(personalToolPermissions);
  const stillBlocked = await app.inject(ownRequest);
  const stillOwnChoices = personalToolPermissionsSchema.parse(stillBlocked.json());
  checkChoice(stillOwnChoices.rows, blockedChoice);
  const ask = { ...payload, mode: IntegrationExample.Ask, expectedSequence: savedReceipt.sequence,
    commandId: randomUUID() };
  const askRequest = { ...saveRequest, payload: ask };
  const changed = await app.inject(askRequest);
  assert.equal(changed.statusCode, 200, changed.body);
  await profiles.run(personalToolPermissions);
  const final = await app.inject(ownRequest);
  const finalChoices = personalToolPermissionsSchema.parse(final.json());
  const changedReceipt = appendReceiptSchema.parse(changed.json());
  const askChoice = { toolName, mode: IntegrationExample.Ask, sequence: changedReceipt.sequence };
  checkChoice(finalChoices.rows, askChoice);
  const stalePayload = { ...payload, commandId: randomUUID() };
  const staleRequest = { ...saveRequest, payload: stalePayload };
  const stale = await app.inject(staleRequest);
  assert.equal(stale.statusCode, 409);
}

it('saves only the signed-in person’s Block or Ask choice', ownToolChoices, fixtureTimeoutMs);

/** Check that changing the saved choice updates both the mode and the sequence. */
async function savedAllowChoice()
{
  const { setup, app, profiles } = await listFixture(IntegrationExample.NoAccount);
  const url = `/api/my/tools/${setup.serverId}/permissions`;
  const toolName = firstToolName(setup);
  const ownHeaders = { ...headers(ActorId.Alice), origin };
  let expectedSequence = 0;
  const modes = [IntegrationExample.Ask, IntegrationExample.Allow, IntegrationExample.Block];
  for (const mode of modes)
  {
    const payload = { toolName, mode, expectedSequence, commandId: randomUUID() };
    const request = { method: HttpMethod.Write, url, headers: ownHeaders, payload };
    const saved = await app.inject(request);
    assert.equal(saved.statusCode, 200, saved.body);
    const savedReceipt = appendReceiptSchema.parse(saved.json());
    expectedSequence = savedReceipt.sequence;
    await profiles.run(personalToolPermissions);
    const ownRequest = { url, headers: headers(ActorId.Alice) };
    const loaded = await app.inject(ownRequest);
    const choices = personalToolPermissionsSchema.parse(loaded.json());
    const expectedChoice = { toolName, mode, sequence: expectedSequence };
    checkChoice(choices.rows, expectedChoice);
  }
}

it('shows saved Allow in personal settings and lets Ask or Block replace it',
  savedAllowChoice, fixtureTimeoutMs);
