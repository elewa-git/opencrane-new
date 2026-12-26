/** @file Check the company account and tool permissions a Routine needs before it can run. */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { savedEventFields } from '@opencrane/events-envelope/testing';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { routineDueSchema } from '@opencrane/events/routines';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { oauthConfigurationDigest } from '@opencrane/tools-credentials-oauth/configuration';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { readCurrentCompanyProfile } from '@opencrane/tools-accounts/company/profile';
import { startOAuthConfigurationChange, finishOAuthConfigurationChange }
  from '@opencrane/tools-accounts/oauth/configuration';
import * as toolPolicy from '@opencrane/tools-review/choices';

import { oauthSelectionFixture } from '../../../../../libs/models/main/test/support/oauth-selection.ts';
import { RoutineRecord, RoutineExample, RefusalCase, routineFields } from '../examples.ts';
import { AccessRole } from '../../conversations/examples.ts';
import { checkRoutineCompanyPreflight, routineCompanyPreflightFromCustody }
  from '../../../src/routines/restrictions/routine-company-preflight.ts';

type Recover = Parameters<typeof readCurrentCompanyProfile>[0]['recover'];

const dueExample = routineDueSchema.parse(routineFields(RoutineRecord.Due));
const companyRefusal = { message: /Routine company unavailable/u };
const editRefusal = { message: /OAuth configuration change unavailable/u };
const profileLifetimeMs = 120_000;
const serviceTimeoutMs = 120_000;
const appendWindowMs = 60_000;
const readTool = 'read';
const companyAccount = 'company';
const confirmedOAuth = 'oauth_confirmed';
const createdBearer = 'bearer_create';
const verifiedAccount = 'verified';
const recoveredCredential = 'recovered';
const selectProfile = 'select';
const serverResource = 'mcp_server';
const missingCredential = 'not_found';
const subjectField = 'subject';
const typeField = 'type';
const statusField = 'status';
const serverField = 'serverId';
const changeField = 'changeId';
const editingConfiguration = 'changing';
const unpublishedServer = 'mcp.server_unpublished';
const readyConfiguration = 'ready';
const startEdit = 'start';
const finishEdit = 'finish';
const savedConfiguration = 'mcp.oauth_configuration_recorded';
const nameField = 'name';
const revisionField = 'revision';
const schemaField = 'schemaDigest';
const destinationField = 'destinationDigest';
const policyField = 'policyRevision';
const costField = 'costCents';
const caseMissingTariff = 'missingTariff';
const blockedTool = 'block';
const approvalRequired = 'ask';
const writeTool = 'write';
const beforeRead = 'before-read';
const afterRead = 'after-read';
const teamGrant = 'team';
const scopesField = 'scopes';
const clientField = 'client';
const deletedCredential = 'deleted';
const changedCredential = 'changed';
const accountField = 'account';
const generationField = 'generation';
const caseMissingServer = 'missing-server';
const caseServer = 'server';
const caseConnection = 'connection';
const caseChoice = 'choice';
const clearSelection = 'clear';
const caseOptIn = 'opt-in';
const casePublication = 'publication';
const caseCustody = 'custody';
const connectionId = 'installed';
const enableOptIn = 'enable';
const saveProfile = 'save';
const profileName = 'profile';
const grantGiven = 'grant.given';
const grantRevoked = 'grant.revoked';
const connectionSelected = 'connection.selected';
const connectionCreated = 'connection.created';
const optInChanged = 'connection.company_opt_in_set';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let serial = 0;

/** Reject accidental database reads while applying access grants. */
function noSql(): never
{
  throw new Error('Grant projection must not use SQL');
}
const database = { query: noSql };
const oauthChangeEvent = z.object({ type: z.string(),
  data: z.object({ status: z.string() }) });

/** Share one disposable authorisation store across these cases. */
async function startAccess()
{
  fga = await openfga();
  binding = await createStore(fga.apiUrl, RoutineExample.Silo);
}

/** Release the authorisation store after the last case. */
async function closeAccess()
{
  await fga?.close();
}
beforeAll(startAccess, serviceTimeoutMs);
afterAll(closeAccess);

/** Isolate each test in its own event store. */
async function startStore()
{
  nats = await natsFixture();
}

/** Release the event store even if the access check failed. */
async function closeStore()
{
  await nats?.close();
}
beforeEach(startStore);
afterEach(closeStore);

/** Bind the saved read tool to its reviewed destination and tariff. */
async function selectTool(serverId: string)
{
  const serverRows = await history(nats.store, `mcp-${serverId}`, RoutineExample.Silo);
  const policy = toolPolicyFromRows(serverRows);

  /** Find the read tool in the published catalogue. */
  function isReadTool(tool: (typeof policy.tools)[number])
  {
    return tool.name === readTool;
  }
  const reviewedTool = policy.tools.find(isReadTool);
  assert.ok(reviewedTool);
  assert.ok(policy.catalogue);
  const destination = new URL('https://example.test/mcp').origin;
  const destinationHash = createHash('sha256');
  destinationHash.update(JSON.stringify(destination));
  const destinationDigest = destinationHash.digest('hex');
  const tool = { name: reviewedTool.name, revision: reviewedTool.revision,
    schemaDigest: policy.catalogue.schemaDigest, destinationDigest,
    policyRevision: policy.policyRevision, costCents: 0 as const };
  const registration = serverRows[0];
  assert.ok(registration);
  const registrationRevision = registration.sequence;
  return { tool, registrationRevision };
}

/** Allow both the owner and assistant to use the installed server. */
async function grantAccess(serverId: string, ownerId: string, assistantId: string)
{
  for (const [granteeKind, granteeId] of [
    [AccessRole.Member, ownerId], [RefusalCase.Assistant, assistantId],
  ]) {
    const grant = envelope(RoutineExample.Silo, grantStream(serverResource, serverId), grantGiven, {
      resourceType: serverResource, resourceId: serverId, granteeKind, granteeId,
      grantedBy: ownerId,
    });
    await nats.seed([grant]);
    const grants = memberAuthorisation(binding, nats.store);
    await grants.handler.handle(grant, database);
  }
}

/** Save the account and grant access before testing changes to either one. */
async function fixture(shouldRecordConfiguration = true, useSavedVerified = false)
{
  serial += 1;
  const serverId = `installed${serial}`;
  const profileId = profileName;
  const ownerId = `owner${serial}`;
  const selected = await oauthSelectionFixture(nats, ownerId, serverId, profileId);
  const access = await selectTool(serverId);
  const { tool, registrationRevision } = access;
  const optInSubject = `connection-company-${serverId}`;
  const optIn = envelope(RoutineExample.Silo, optInSubject, optInChanged, {
    serverId, connectionId, registrationRevision, enabled: true,
    changedBy: AccessRole.Admin, expectedSequence: 0,
  }, connectionOperationId(RoutineExample.Silo, optInSubject, enableOptIn));
  optIn.source = RoutineExample.Server;
  optIn.commandId = enableOptIn;
  optIn.principal = { kind: RoutineExample.Human, id: AccessRole.Admin };
  await nats.seed([optIn]);
  const profileSubject = `connection-company:${serverId}:${profileId}`;
  const operationId = connectionOperationId(RoutineExample.Silo, profileSubject, saveProfile);
  const savedAccount = { issuer: 'https://issuer.test', subject: 'verified-bot',
    scopes: ['openid', readTool], expiresAt: Date.now() + profileLifetimeMs };
  const accountHash = createHash('sha256');
  accountHash.update(JSON.stringify(savedAccount));
  const verifiedAccountDigest = accountHash.digest('hex');
  const activationBase = { connectionId, ownerKind: companyAccount, purpose: companyAccount,
    generation: 1, uid: 'uid', resourceVersion: '1',
    endpointDigest: selected.configuration.endpointDigest, operationId,
    changedBy: AccessRole.Admin, expectedSequence: 0, appendUntil: Date.now() + appendWindowMs,
    registrationRevision,
    optInRevision: await nats.store.head(optInSubject) };
  const activation = useSavedVerified
    ? { ...activationBase, reason: confirmedOAuth, account: savedAccount,
      configurationDigest: oauthConfigurationDigest(selected.configuration) }
    : { ...activationBase, reason: createdBearer };
  const profile = envelope(RoutineExample.Silo, profileSubject, connectionCreated, {
    siloId: RoutineExample.Silo, custodianId: AccessRole.Admin, serverId, profile: profileId,
    secretRef: 'secret:synthetic', activation,
  }, operationId);
  profile.source = RoutineExample.Server;
  profile.commandId = saveProfile;
  profile.principal = { kind: RoutineExample.Human, id: AccessRole.Admin };
  await nats.seed([profile]);
  const profileRevision = await nats.store.head(profileSubject);
  const accountDigest = useSavedVerified ? verifiedAccountDigest : 'a'.repeat(64);
  const accountId = 'verified-bot';
  const evidence = { status: verifiedAccount, siloId: RoutineExample.Silo, serverId, profileId,
    ownerKind: companyAccount, connectionId, profileRevision,
    generation: 1, accountDigest,
    configurationDigest: oauthConfigurationDigest(selected.configuration),
    custodyRecordVersion: '1', accountId, scopes: ['openid', readTool], expiresAt: Date.now() + profileLifetimeMs };

  /** Read the saved company identity for this case. */
  function readProfile(_rows: StoredEvent[])
  {
    return evidence;
  }
  const recover = vi.fn<Recover>();
  recover.mockResolvedValue({ status: recoveredCredential, identity: {
    reference: 'synthetic', uid: 'uid', resourceVersion: '1' } });
  const savedReader = readCurrentCompanyProfile({ recover });
  const selectionSubject = `connection-selection-${ownerId}-${serverId}`;
  const choice = { action: selectProfile, userId: ownerId, serverId,
    connectionId, profileId, profileRevision, expectedSequence: 0,
    ownerKind: companyAccount, siloId: RoutineExample.Silo, generation: 1, accountDigest };
  const hash = createHash('sha256');
  hash.update(JSON.stringify([RoutineExample.Silo, selectionSubject, caseChoice]));
  const selection = envelope(RoutineExample.Silo, selectionSubject, connectionSelected, choice,
    hash.digest('hex'));
  selection.source = RoutineExample.Server;
  selection.commandId = caseChoice;
  selection.principal = { kind: RoutineExample.Human, id: ownerId };
  await nats.seed([selection]);
  const due = dueExample;
  const definition = { ...due.definition, ownerId, serverId, connectionId, profileId,
    profileRevision, connectionRevision: profileRevision, companyAccountId: accountId,
    scopes: [readTool], tool };
  const run = { ...due, definition };
  const assistantId = definition.assistantId;
  await grantAccess(serverId, ownerId, assistantId);

  /** Save the current OAuth configuration as the completed edit. */
  async function recordConfiguration()
  {
    const change = await startOAuthConfigurationChange(nats.store, RoutineExample.Silo, serverId);
    await finishOAuthConfigurationChange(nats.store, RoutineExample.Silo, serverId, change,
      selected.loadConfiguration);
  }
  if (shouldRecordConfiguration)
    await recordConfiguration();

  /** Check the saved occurrence against current company access and credentials. */
  async function preflight(reader = useSavedVerified ? savedReader : readProfile)
  {
    const authority = { store: nats.store, binding, silo: RoutineExample.Silo };
    return checkRoutineCompanyPreflight(authority, run, 1, selected.loadConfiguration, reader);
  }
  return { preflight, evidence, definition, tool, recover,
    configuration: selected.configuration, loadConfiguration: selected.loadConfiguration,
    profileSubject, optInSubject, serverId, ownerId, assistantId, selectionSubject };
}

/** Confirm an unchanged account without sending or charging for a call. */
async function valid()
{
  const current = await fixture();
  const append = vi.spyOn(nats.store, 'append');
  const result = await current.preflight();
  assert.equal(result.occurrenceId, dueExample.occurrenceId);
  assert.equal(result.rootId, dueExample.rootId);
  assert.equal(result.computerGeneration, 1);
  assert.equal(result.configurationDigest, oauthConfigurationDigest(current.configuration));
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  append.mockRestore();
}
it('checks one current company binding for the saved occurrence without sending', valid);

/** Recheck the saved credential before each use. */
async function savedVerifiedProfile()
{
  const current = await fixture(true, true);
  const append = vi.spyOn(nats.store, 'append');
  const preflight = routineCompanyPreflightFromCustody(nats.store, binding, RoutineExample.Silo,
    current.loadConfiguration, { recover: current.recover });
  const company = await preflight({ ...dueExample,
    definition: current.definition }, 1);
  assert.equal(company.configurationDigest, oauthConfigurationDigest(current.configuration));
  const recoverCheck = expect(current.recover);
  recoverCheck.toHaveBeenCalled();
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  current.recover.mockResolvedValue({ status: missingCredential });
  await assert.rejects(company.confirmCurrent(), companyRefusal);
  append.mockRestore();
}
it('checks a saved verified company profile and refuses lost custody before use',
  savedVerifiedProfile);

/** Require a saved copy of the current OAuth configuration. */
async function missingRecordedConfiguration()
{
  const current = await fixture(false);
  await assert.rejects(current.preflight(), companyRefusal);
}
it('refuses company preflight when no OAuth configuration has been recorded',
  missingRecordedConfiguration);

/** Refuse access until the current edit has finished. */
async function unfinishedConfigurationEdit()
{
  const current = await fixture();
  await startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId);
  await assert.rejects(current.preflight(), companyRefusal);
}
it('refuses company preflight while an OAuth configuration edit is unfinished',
  unfinishedConfigurationEdit);

/** Allow only one unfinished edit per server. */
async function refusesSecondUnfinishedConfigurationEdit()
{
  const current = await fixture();
  await startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId);
  const before = await nats.store.head(`mcp-${current.serverId}`);
  await assert.rejects(startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId), editRefusal);
  assert.equal(await nats.store.head(`mcp-${current.serverId}`), before);
}
it('refuses another OAuth edit while the previous edit is unfinished',
  refusesSecondUnfinishedConfigurationEdit);

/** Verify the exact event that started this edit. */
async function refusesChangedOAuthStart(field: typeof RefusalCase.SiloField | typeof subjectField | typeof typeField | typeof statusField |
  typeof serverField | typeof changeField)
{
  const current = await fixture();
  const change = await startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId);
  const subject = `mcp-${current.serverId}`;
  const before = await nats.store.head(subject);
  const readEvent = nats.store.readEvent.bind(nats.store);

  /** Change one field of the saved start before the final read. */
  async function changedStart(...args: Parameters<typeof readEvent>)
  {
    const row = await readEvent(...args);
    const event = { ...row.event };
    const data: { serverId: string; changeId: string; status: string;
      configurationDigest?: string } = { serverId: current.serverId,
      changeId: change.changeId, status: editingConfiguration };
    if (field === RefusalCase.SiloField)
      event.silo = 'another-silo';
    if (field === subjectField)
      event.subject = 'mcp-another-server';
    if (field === typeField)
      event.type = unpublishedServer;
    if (field === statusField) {
      data.status = readyConfiguration;
      data.configurationDigest = 'a'.repeat(64);
    }
    if (field === serverField)
      data.serverId = 'another-server';
    if (field === changeField)
      data.changeId = '00000000-0000-4000-8000-000000000001';
    event.data = data;
    return { ...row, event };
  }
  const spy = vi.spyOn(nats.store, 'readEvent');
  spy.mockImplementation(changedStart);
  try {
    await assert.rejects(finishOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId,
      change, current.loadConfiguration), editRefusal);
    assert.equal(await nats.store.head(subject), before);
  } finally {
    spy.mockRestore();
  }
}
it.each([RefusalCase.SiloField, subjectField, typeField, statusField, serverField, changeField] as const)(
  'refuses an OAuth finish with changed start %s', refusesChangedOAuthStart);

/** Keep a competing edit from being overwritten. */
async function refusesOAuthAppendConflict(stage: typeof startEdit | typeof finishEdit)
{
  const current = await fixture();
  const subject = `mcp-${current.serverId}`;
  const change = stage === finishEdit
    ? await startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId) : undefined;
  const append = nats.store.append.bind(nats.store);
  let injected = false;

  /** Insert another edit immediately before publication. */
  async function conflictOnChange(...args: Parameters<typeof append>)
  {
    const proposed = oauthChangeEvent.safeParse(args[0].event);
    const expectedStatus = stage === startEdit ? editingConfiguration : readyConfiguration;
    if (!injected && proposed.success &&
        proposed.data.type === savedConfiguration &&
        proposed.data.data.status === expectedStatus) {
      injected = true;
      const competing = envelope(RoutineExample.Silo, subject, unpublishedServer, {
        serverId: current.serverId, unpublishedBy: AccessRole.Admin });
      await nats.seed([competing]);
    }
    return append(...args);
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(conflictOnChange);
  try {
    if (stage === startEdit) {
      await assert.rejects(startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId), editRefusal);
    } else {
      await assert.rejects(finishOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId,
        change!, current.loadConfiguration), editRefusal);
    }
    assert.equal(injected, true);
  } finally {
    spy.mockRestore();
  }
}
it.each([startEdit, finishEdit] as const)(
  'refuses an OAuth %s whose conditional save conflicts', refusesOAuthAppendConflict);

/** Reject a configuration that no longer matches the saved account. */
async function changedConfigurationDigest()
{
  const current = await fixture();
  const mismatchedRecord = envelope(RoutineExample.Silo, `mcp-${current.serverId}`,
    savedConfiguration, { serverId: current.serverId,
      changeId: '00000000-0000-4000-8000-000000000001', status: readyConfiguration,
      configurationDigest: '0'.repeat(64) });
  await nats.seed([mismatchedRecord]);
  await assert.rejects(current.preflight(), companyRefusal);
}
it('refuses company preflight when loaded OAuth settings differ from the recorded digest',
  changedConfigurationDigest);

/** Check every field that identifies the saved tool and its cost. */
async function changedSavedTool(field: string)
{
  const current = await fixture();
  const changed = { ...current.tool };
  if (field === nameField)
    changed.name = writeTool;
  if (field === revisionField)
    changed.revision = 'f'.repeat(64);
  if (field === schemaField)
    changed.schemaDigest = 'f'.repeat(64);
  if (field === destinationField)
    changed.destinationDigest = 'f'.repeat(64);
  if (field === policyField)
    changed.policyRevision += 1;
  if (field === costField)
    Object.assign(changed, { costCents: 1 });
  if (field === caseMissingTariff)
    Object.assign(changed, { costCents: undefined });
  Object.assign(current.definition, { tool: changed });
  const append = vi.spyOn(nats.store, 'append');
  await assert.rejects(current.preflight(), companyRefusal);
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  append.mockRestore();
}
it.each([nameField, revisionField, schemaField, destinationField,
  policyField, costField, caseMissingTariff])(
  'refuses a changed saved company tool %s without sending', changedSavedTool);

/** Apply the current tool policy when reading an earlier selection. */
async function currentToolMode(mode: typeof blockedTool | typeof approvalRequired)
{
  const current = await fixture();
  current.evidence.scopes = ['openid', readTool, writeTool];
  const changed = envelope(RoutineExample.Silo, `mcp-${current.serverId}`, 'mcp.tool_mode_set', {
    serverId: current.serverId, connectionId, toolName: readTool,
    toolRevision: current.tool.revision, mode, setBy: AccessRole.Admin,
  });
  await nats.seed([changed]);
  const rows = await history(nats.store, `mcp-${current.serverId}`, RoutineExample.Silo);
  const policy = toolPolicyFromRows(rows);
  current.tool.policyRevision = policy.policyRevision;
  const change = await startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId);
  current.configuration.policyRevision = policy.policyRevision;
  current.evidence.configurationDigest = oauthConfigurationDigest(current.configuration);
  await finishOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId, change,
    current.loadConfiguration);

  /** Find the unrestricted tool used as a control. */
  function isWriteTool(tool: (typeof policy.tools)[number])
  {
    return tool.name === writeTool;
  }
  const publishedWrite = policy.tools.find(isWriteTool);
  assert.ok(publishedWrite);
  assert.equal(policy.published, true);
  assert.equal(publishedWrite.mode, 'allow');
  await assert.rejects(current.preflight(), companyRefusal);
  current.tool.name = writeTool;
  current.tool.revision = publishedWrite.revision;
  current.definition.scopes = [writeTool];
  assert.notEqual(await current.preflight(), undefined);
}
it.each([blockedTool, approvalRequired] as const)(
  'refuses a currently %s selected tool while another tool is usable', currentToolMode);

/** Require the scopes for the selected tool. */
async function missingExactToolScopes()
{
  const current = await fixture();
  current.evidence.scopes = ['openid', readTool, writeTool];
  const change = await startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId);
  current.configuration.toolScopes.read = [writeTool];
  current.evidence.configurationDigest = oauthConfigurationDigest(current.configuration);
  await finishOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId, change,
    current.loadConfiguration);
  await assert.rejects(current.preflight(), companyRefusal);
  current.definition.scopes = [readTool, writeTool];
  assert.notEqual(await current.preflight(), undefined);
}
it('refuses missing frozen scopes for the exact tool while another tool is usable',
  missingExactToolScopes);

/** Reject a selection whose current cost is missing. */
async function unknownCurrentTariff()
{
  const current = await fixture();
  current.evidence.scopes = ['openid', readTool, writeTool];
  const rows = await history(nats.store, `mcp-${current.serverId}`, RoutineExample.Silo);
  const policy = toolPolicyFromRows(rows);

  /** Drop only the tariff attached to the selected tool. */
  function removeReadTariff(tool: (typeof policy.tools)[number])
  {
    if (tool.name !== readTool)
      return tool;
    const withoutTariff = { ...tool };
    Reflect.deleteProperty(withoutTariff, costField);
    return withoutTariff;
  }
  const policyWithoutReadTariff = { ...policy, tools: policy.tools.map(removeReadTariff) };
  const policySpy = vi.spyOn(toolPolicy, 'toolPolicyFromRows');
  policySpy.mockReturnValue(policyWithoutReadTariff);
  try {
    await assert.rejects(current.preflight(), companyRefusal);
  } finally {
    policySpy.mockRestore();
  }
  assert.notEqual(await current.preflight(), undefined);
}
it('refuses an unknown current tariff even when another tool is usable', unknownCurrentTariff);

/** Reject a selection without a saved tool. */
async function missingSavedTool()
{
  const current = await fixture();
  Object.assign(current.definition, { tool: undefined });
  await assert.rejects(current.preflight(), companyRefusal);
}
it('refuses a routine without an exact saved company tool', missingSavedTool);

/** Recheck credentials after a successful preflight. */
async function stale()
{
  const current = await fixture();
  const binding = await current.preflight();
  const changed = envelope(RoutineExample.Silo, current.optInSubject,
    optInChanged, { serverId: current.serverId,
      connectionId, registrationRevision: 1, enabled: false,
      changedBy: AccessRole.Admin, expectedSequence: await nats.store.head(current.optInSubject) });
  await nats.seed([changed]);
  await assert.rejects(binding.confirmCurrent(), companyRefusal);
}
it('refuses a preflight kept across a later connection change', stale);

/** Prevent an account switch after the first check. */
async function changedAccountAfterPreflight()
{
  const current = await fixture();
  const company = await current.preflight();
  current.evidence.accountId = 'different';
  await assert.rejects(company.confirmCurrent(), companyRefusal);
}
it('refuses a changed account result from the trusted reader after preflight',
  changedAccountAfterPreflight);

/** Confirm the current tool again before allowing a send. */
async function changedToolBeforeSender()
{
  const current = await fixture();
  const company = await current.preflight();
  const changed = envelope(RoutineExample.Silo, `mcp-${current.serverId}`, 'mcp.tool_mode_set', {
    serverId: current.serverId, connectionId, toolName: current.tool.name,
    toolRevision: current.tool.revision, mode: blockedTool, setBy: AccessRole.Admin,
  });
  await nats.seed([changed]);
  await assert.rejects(company.confirmCurrent(), companyRefusal);
}
it('refuses a tool policy change between preflight and sender', changedToolBeforeSender);

/** Keep elapsed time fixed while an access check waits for an event. */
function holdRaceClocks()
{
  const wallClock = vi.spyOn(Date, 'now');
  wallClock.mockReturnValue(Date.now());
  const monotonicClock = vi.spyOn(performance, 'now');
  monotonicClock.mockReturnValue(1);

  /** Restore real time after the interleaved operations finish. */
  function restore()
  {
    monotonicClock.mockRestore();
    wallClock.mockRestore();
  }
  return { restore };
}

/** Pause one stream read while an independent change is saved. */
function holdPositionRead(subjectToHold: string,
  phase: typeof beforeRead | typeof afterRead = afterRead)
{
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const readPosition = nats.store.readStream.bind(nats.store);

  /** Stop just before or after reading the requested position. */
  async function* heldPosition(...args: Parameters<typeof nats.store.readStream>)
  {
    const [subject] = args;
    if (subject === subjectToHold && phase === beforeRead) {
      entered.resolve();
      await release.promise;
    }
    const rows = readPosition(...args);
    const first = await rows.next();
    if (subject === subjectToHold && phase === afterRead) {
      entered.resolve();
      await release.promise;
    }
    if (!first.done)
      yield first.value;
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(heldPosition);
  return { entered: entered.promise, release: release.resolve, spy };
}

/** Create a write on a stream outside the company access checks. */
function independentWrite(current: Awaited<ReturnType<typeof fixture>>)
{
  return envelope(RoutineExample.Silo, `ownership-race${current.serverId}`, 'ownership.seeded',
    { ownerIds: [current.ownerId] });
}

/** Recheck the tool policy after another stream has been read. */
async function policyChangedDuringLaterRead()
{
  const current = await fixture();
  const company = await current.preflight();
  const grantSubject = grantStream(serverResource, current.serverId);
  const clock = holdRaceClocks();
  const held = holdPositionRead(grantSubject);
  try {
    const confirmation = company.confirmCurrent();
    await held.entered;
    const block = envelope(RoutineExample.Silo, `mcp-${current.serverId}`, 'mcp.tool_mode_set', {
      serverId: current.serverId, connectionId, toolName: current.tool.name,
      toolRevision: current.tool.revision, mode: blockedTool, setBy: AccessRole.Admin,
    });
    await nats.seed([block]);
    held.release();
    await assert.rejects(confirmation, companyRefusal);
  } finally {
    held.release();
    held.spy.mockRestore();
    clock.restore();
  }
}
it('refuses a policy Block saved during a later grant position read',
  policyChangedDuringLaterRead);

/** Give the Routine owner access through a team. */
async function addTeamGrant(current: Awaited<ReturnType<typeof fixture>>)
{
  const teamId = `group-${current.ownerId}`;
  const teamSubject = `team-${teamId}`;
  const created = envelope(RoutineExample.Silo, teamSubject, 'team.created', {
    teamId, name: 'Test group', createdBy: current.ownerId,
  });
  const added = envelope(RoutineExample.Silo, teamSubject, 'team.member_added', {
    teamId, memberId: current.ownerId, addedBy: current.ownerId,
  });
  const grant = envelope(RoutineExample.Silo, grantStream(serverResource, current.serverId), grantGiven, {
    resourceType: serverResource, resourceId: current.serverId, granteeKind: teamGrant,
    granteeId: teamId, grantedBy: current.ownerId,
  });
  const handler = memberAuthorisation(binding, nats.store).handler;
  for (const event of [created, added, grant]) {
    await nats.seed([event]);
    await handler.handle(event, database);
  }
  return { teamId, teamSubject };
}

/** Refuse a team grant removed during the last access check. */
async function teamGrantRevokedDuringLaterRead()
{
  const current = await fixture();
  const team = await addTeamGrant(current);
  const company = await current.preflight();
  const clock = holdRaceClocks();
  const held = holdPositionRead(team.teamSubject);
  try {
    const confirmation = company.confirmCurrent();
    await held.entered;
    const revoke = envelope(RoutineExample.Silo, grantStream(serverResource, current.serverId),
      grantRevoked, { resourceType: serverResource, resourceId: current.serverId,
        granteeKind: teamGrant, granteeId: team.teamId, revokedBy: current.ownerId });
    await nats.seed([revoke]);
    held.release();
    await assert.rejects(confirmation, companyRefusal);
  } finally {
    held.release();
    held.spy.mockRestore();
    clock.restore();
  }
}
it('refuses a team grant revoked during a later team position read',
  teamGrantRevokedDuringLaterRead);

/** Repeat one saved change so its stream position advances during the access check. */
function repeatCompanyChange(subject: string, rows: readonly StoredEvent[])
{
  const previous = rows.at(-1)?.event;
  if (!previous) {
    throw new Error('Expected a saved company change');
  }
  const fields = savedEventFields.parse(previous.data);
  return envelope(RoutineExample.Silo, subject, previous.type, fields);
}

/** Exercise a change on either side of each position read. */
async function changedCompanyStreamDuringRead()
{
  const clock = holdRaceClocks();
  try {
    for (let readIndex = 0; readIndex < 12; readIndex += 1) {
      for (let streamIndex = 0; streamIndex < 7; streamIndex += 1) {
        const current = await fixture();
        const team = await addTeamGrant(current);
        const company = await current.preflight();
        const subjects = [current.profileSubject, `mcp-${current.serverId}`,
          current.optInSubject, current.selectionSubject,
          grantStream(serverResource, current.serverId), team.teamSubject];
        const changedSubject = subjects[streamIndex];
        let change: ReturnType<typeof envelope> | undefined;
        if (changedSubject) {
          const rows = await history(nats.store, changedSubject, RoutineExample.Silo);
          change = repeatCompanyChange(changedSubject, rows);
        }

        /** Save the chosen change while the read waits. */
        async function changeCompany()
        {
          if (change) {
            await nats.seed([change]);
          } else {
            current.configuration.toolScopes.read = [writeTool];
          }
        }
        const phase = readIndex < subjects.length ? beforeRead : afterRead;
        const subjectToHold = subjects[readIndex % subjects.length];
        if (!subjectToHold)
          throw new Error('Missing company position subject');
        const held = holdPositionRead(subjectToHold, phase);
        let refused: boolean;
        try {
          const confirmation = company.confirmCurrent();
          await held.entered;
          await changeCompany();
          held.release();
          try {
            await confirmation;
            refused = false;
          } catch (error) {
            if (!(error instanceof Error))
              throw error;
            assert.equal(error.message, 'Routine company unavailable');
            refused = true;
          }
        } finally {
          held.release();
          held.spy.mockRestore();
        }
        assert.equal(refused, true, `stream ${streamIndex}, read ${readIndex}`);
      }
    }
  } finally {
    clock.restore();
  }
}
it('refuses all 84 company and OAuth changes during position reads',
  changedCompanyStreamDuringRead, serviceTimeoutMs);

/** Check all saved positions at the point of publication. */
async function changedCompanyStreamBeforeWrite()
{
  for (let streamIndex = 0; streamIndex < 7; streamIndex += 1) {
    const current = await fixture();
    const team = await addTeamGrant(current);
    const company = await current.preflight();
    const subjects = [current.profileSubject, `mcp-${current.serverId}`,
      current.optInSubject, current.selectionSubject,
      grantStream(serverResource, current.serverId), team.teamSubject];
    const changedSubject = subjects[streamIndex];
    const snapshot = await company.confirmCurrent();
    let change: ReturnType<typeof envelope> | undefined;
    if (changedSubject) {
      const rows = await history(nats.store, changedSubject, RoutineExample.Silo);
      change = repeatCompanyChange(changedSubject, rows);
      await nats.seed([change]);
    } else {
      current.configuration.toolScopes.read = [writeTool];
    }
    const event = independentWrite(current);
    if (changedSubject) {
      const result = await nats.store.append({ event, expectedSequence: 0,
        expectedGlobalSequence: snapshot });
      assert.equal(result.status, 'conflict', `stream ${streamIndex}`);
    } else {
      const result = await nats.store.append({ event, expectedSequence: 0,
        expectedGlobalSequence: snapshot, checkAccess: company.confirmCurrent });
      assert.equal(result.status, 'unavailable', 'OAuth configuration');
    }
  }
}
it('refuses a change to every company stream between check and write',
  changedCompanyStreamBeforeWrite, 30_000);

/** Refuse a late change to the client or its scopes. */
async function oauthChangedAfterLastRead(kind: typeof scopesField | typeof clientField)
{
  const current = await fixture();
  const company = await current.preflight();
  const event = independentWrite(current);

  /** Change the selected OAuth setting without saving a new event. */
  function updateConfiguration()
  {
    if (kind === scopesField) {
      current.configuration.toolScopes.read = [writeTool];
    } else {
      current.configuration.clientId = 'replacement';
    }
  }

  /** Replace the configuration just after the final read. */
  async function checkThenChangeConfiguration()
  {
    await company.confirmCurrent();
    const change = await startOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId);
    updateConfiguration();
    await finishOAuthConfigurationChange(nats.store, RoutineExample.Silo, current.serverId, change,
      current.loadConfiguration);
  }
  const command = { event, expectedSequence: 0,
    checkAccess: checkThenChangeConfiguration };
  const result = await nats.store.append(command);
  assert.equal(result.status, 'conflict');
  assert.equal(await nats.store.head(event.subject), 0);
  const serverRows = await history(nats.store, `mcp-${current.serverId}`, RoutineExample.Silo);
  const lastConfiguration = serverRows.at(-1)!.event;
  assert.equal(lastConfiguration.type, savedConfiguration);
  const expectedConfiguration = { status: readyConfiguration,
    configurationDigest: oauthConfigurationDigest(current.configuration) };
  const dataCheck = expect(lastConfiguration.data);
  dataCheck.toMatchObject(expectedConfiguration);
}
it.each([scopesField, clientField] as const)(
  'refuses an OAuth %s change after the final read and before publication',
  oauthChangedAfterLastRead);

/** Require a fresh read after a credential is changed or removed. */
async function custodyChangedAfterRecover(kind: typeof deletedCredential | typeof changedCredential)
{
  const current = await fixture(true, true);
  const recovered: Awaited<ReturnType<Recover>> = { status: recoveredCredential, identity: {
    reference: 'synthetic', uid: 'uid', resourceVersion: '1' } };
  let custodyResult:
    Awaited<ReturnType<Recover>> = recovered;
  let reads = 0;
  let preflightComplete = false;
  let changed = false;

  /** Return the current version of the test credential. */
  function recover()
  {
    reads += 1;
    const result = custodyResult;
    if (preflightComplete && !changed) {
      changed = true;
      queueMicrotask(changeCustody);
    }
    return Promise.resolve(result);
  }

  /** Remove the credential or replace its saved version. */
  function changeCustody()
  {
    if (kind === deletedCredential) {
      custodyResult = { status: missingCredential };
    } else {
      custodyResult = { status: recoveredCredential, identity: {
        reference: 'synthetic', uid: 'uid', resourceVersion: '2' } };
    }
  }
  const preflight = routineCompanyPreflightFromCustody(nats.store, binding, RoutineExample.Silo,
    current.loadConfiguration, { recover });
  const company = await preflight({ ...dueExample,
    definition: current.definition }, 1);
  preflightComplete = true;
  const event = independentWrite(current);
  const command = { event, expectedSequence: 0, checkAccess: company.confirmCurrent };
  const result = await nats.store.append(command);
  assert.equal(result.status, 'unavailable');
  assert.equal(await nats.store.head(event.subject), 0);
  assert.equal(changed, true);
  assert.ok(reads > 3);
}
it.each([deletedCredential, changedCredential] as const)(
  'refuses a credential %s after recover returns and before send authorisation',
  custodyChangedAfterRecover);

/** Confirm the original credential version again at use time. */
async function custodyChangedBeforePublication(kind: typeof deletedCredential | typeof changedCredential)
{
  const current = await fixture(true, true);
  let result: Awaited<ReturnType<Recover>> = {
    status: recoveredCredential, identity: {
      reference: 'synthetic', uid: 'uid', resourceVersion: '1' },
  };

  /** Return the current version of the test credential. */
  function recover()
  {
    return Promise.resolve(result);
  }
  const preflight = routineCompanyPreflightFromCustody(nats.store, binding, RoutineExample.Silo,
    current.loadConfiguration, { recover });
  const company = await preflight({ ...dueExample,
    definition: current.definition }, 1);
  const event = independentWrite(current);

  /** Change custody after the write check completes. */
  async function checkThenChange()
  {
    await company.confirmCurrent();
    if (kind === deletedCredential) {
      result = { status: missingCredential };
    } else {
      result = { status: recoveredCredential, identity: {
        reference: 'synthetic', uid: 'uid', resourceVersion: '2' } };
    }
  }
  const command = { event, expectedSequence: 0, checkAccess: checkThenChange };
  const appended = await nats.store.append(command);
  assert.equal(appended.status, 'appended');
  assert.equal(company.custodyRecordVersion, '1');
  await assert.rejects(company.confirmCredentialUse(company.custodyRecordVersion), companyRefusal);
}
it.each([deletedCredential, changedCredential] as const)(
  'refuses credential use after a %s between final read and publication',
  custodyChangedBeforePublication);

/** Refuse a different identity even when the reader succeeds. */
async function changedUseEvidenceWithoutError()
{
  const current = await fixture();
  let changed = false;

  /** Read the saved company identity for this case. */
  function readProfile(_rows: StoredEvent[])
  {
    const evidence = { ...current.evidence };
    if (changed)
      evidence.accountId = 'another-account';
    const result = { ...evidence, status: verifiedAccount,
      ownerKind: companyAccount, generation: 1 } as const;
    return Promise.resolve(result);
  }
  const company = await current.preflight(readProfile);
  changed = true;
  await assert.rejects(company.confirmCredentialUse(company.custodyRecordVersion), companyRefusal);
}
it('refuses changed use-time evidence even when the reader succeeds',
  changedUseEvidenceWithoutError);

/** Reject a request to use a different credential version. */
async function wrongUseVersion()
{
  const current = await fixture();
  const company = await current.preflight();
  await assert.rejects(company.confirmCredentialUse('another-version'), companyRefusal);
}
it('refuses a use-time version different from the authorised version', wrongUseVersion);

/** Require a saved version before approving a company credential. */
async function missingCustodyVersion()
{
  const current = await fixture();
  Reflect.deleteProperty(current.evidence, 'custodyRecordVersion');
  await assert.rejects(current.preflight(), companyRefusal);
}
it('requires a credential version after the shared profile reader accepts its absence',
  missingCustodyVersion);

/** Recheck a grant that was revoked after preflight. */
async function staleGrant()
{
  const current = await fixture();
  const company = await current.preflight();
  const revoke = envelope(RoutineExample.Silo, grantStream(serverResource, current.serverId),
    grantRevoked, { resourceType: serverResource, resourceId: current.serverId,
      granteeKind: RefusalCase.Assistant, granteeId: current.assistantId,
      revokedBy: current.ownerId });
  await nats.seed([revoke]);
  await assert.rejects(company.confirmCurrent(), companyRefusal);
}
it('refuses an MCP grant revoked after preflight', staleGrant);

/** Require evidence that the access projection has applied the grant. */
async function unappliedGrant()
{
  const current = await fixture();
  const grant = envelope(RoutineExample.Silo, grantStream(serverResource, current.serverId),
    grantGiven, { resourceType: serverResource, resourceId: current.serverId,
      granteeKind: RefusalCase.Assistant, granteeId: current.assistantId,
      grantedBy: current.ownerId });
  await nats.seed([grant]);
  await assert.rejects(current.preflight(), companyRefusal);
}
it('refuses a server grant whose access receipt is not applied', unappliedGrant);

/** Reject each stale company setting before allocating money. */
async function changed(kind: string)
{
  const current = await fixture();
  if (kind === accountField)
    current.evidence.accountId = 'different';
  if (kind === scopesField)
    current.evidence.scopes = ['openid'];
  if (kind === revisionField)
    current.evidence.profileRevision += 1;
  if (kind === generationField)
    current.evidence.generation += 1;
  if (kind === caseMissingServer)
    Object.assign(current.definition, { serverId: undefined });
  if (kind === caseServer)
    Object.assign(current.definition, { serverId: 'replacement' });
  if (kind === caseConnection)
    Object.assign(current.definition, { connectionId: 'replacement' });
  if (kind === caseChoice) {
    const changed = envelope(RoutineExample.Silo, current.selectionSubject, connectionSelected, {
      action: clearSelection, userId: current.ownerId, serverId: current.serverId,
      connectionId, expectedSequence: await nats.store.head(current.selectionSubject),
    });
    await nats.seed([changed]);
  }
  if (kind === caseOptIn) {
    const changed = envelope(RoutineExample.Silo, current.optInSubject,
      optInChanged, { serverId: current.serverId,
        connectionId, registrationRevision: 1, enabled: false,
        changedBy: AccessRole.Admin, expectedSequence: await nats.store.head(current.optInSubject) });
    await nats.seed([changed]);
  }
  if (kind === casePublication) {
    const changed = envelope(RoutineExample.Silo, `mcp-${current.serverId}`,
      unpublishedServer, { serverId: current.serverId, unpublishedBy: AccessRole.Admin });
    await nats.seed([changed]);
  }

  /** Fail the credential lookup before the Routine can use the account. */
  function unavailable(): never
  {
    throw new Error('Custody unavailable');
  }
  const reader = kind === caseCustody ? unavailable : undefined;
  const append = vi.spyOn(nats.store, 'append');
  await assert.rejects(current.preflight(reader), companyRefusal);
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  append.mockRestore();
}
it.each([accountField, scopesField, caseCustody, revisionField, generationField, caseMissingServer,
  caseServer, caseConnection, caseChoice, caseOptIn, casePublication])(
  'refuses changed company %s before any allowance', changed);

/** Refuse revocation even while the access projection is behind. */
async function revokedGrant(kind: typeof AccessRole.Member | typeof RefusalCase.Assistant, applied: boolean)
{
  const current = await fixture();
  const granteeId = kind === AccessRole.Member ? current.ownerId : current.assistantId;
  const revoke = envelope(RoutineExample.Silo, grantStream(serverResource, current.serverId),
    grantRevoked, { resourceType: serverResource, resourceId: current.serverId,
      granteeKind: kind, granteeId, revokedBy: current.ownerId });
  await nats.seed([revoke]);
  if (applied) {
    const grants = memberAuthorisation(binding, nats.store);
    await grants.handler.handle(revoke, database);
  }
  await assert.rejects(current.preflight(), companyRefusal);
}
for (const kind of [AccessRole.Member, RefusalCase.Assistant] as const) {
  const checkGrant = revokedGrant.bind(undefined, kind);
  it.each([true, false])(`refuses ${kind} MCP grant loss, applied=%s`, checkGrant);
}
