/** @file Check Routine delivery from worker ownership through the final Computer acknowledgement. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { grantStream } from '@opencrane/authz/members';
import { until } from '@opencrane/authz/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { rootTotals } from '@opencrane/models/root-budget';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { foldCompanyConnection } from '@opencrane/models/company-bearer';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { companySelectionFacts } from '@opencrane/models/company-selection';
import { readCurrentCompanyProfile } from '@opencrane/tools-accounts/company/profile';

import { routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { holdFixtureClock } from '../../../../ops/test/support/routine-clock.ts';
import { expectRoutineInput } from '../../support/routines/delivery/routine-prose.ts';
import * as routineSession from '../../../src/routines/preparation/routine-session.ts';
import {
  createRoutineComposition, createRoutineCompanyDelivery,
} from '../../../src/routines/delivery/routine-composition.ts';
import { bindRoutineBudgetOwner } from '../../../src/routines/delivery/routine-delivery-owner.ts';
import { routineCompanyPreflightFromCustody } from '../../../src/routines/restrictions/routine-company-preflight.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionFrame, WorkStatus, Execution, MessageField,
  GrantResource,
} from '../../conversations/examples.ts';
import { observeFrames } from '../bridge-frames.ts';
import { RoutineRecord, RoutineExample } from '../examples.ts';
import {
  nats, binding, actor, preparedComputer, company, input, conversationId, messageId,
  turnId, rootId, proposedEvent, clock, checkCurrent, worker, record, forbidden,
  startBudget, releaseOwnership, setup, cleanup, advanceWake,
  syntheticConfirmCredentialUse, syntheticCompanyPreflight, compose, saved, sendPrepared,
} from './composition-fixture.ts';

const readTool = 'read';
const recoveredSecret = 'recovered';
const activeRoutine = 'active';
const teamResource = 'team';
const occurrenceField = 'occurrenceId';
const rootField = 'rootId';
const computerGenerationField = 'computerGeneration';
/** Preserve the public status when delivery cannot be confirmed. */
const unconfirmedSend = 'unknown';
const firstThread = 'native-1';
const sentTurn = 'sent';
const confirmedTurn = 'confirmed';
const choiceChange = 'choice';
const memberResource = 'member';
const assistantResource = 'assistant';
const grantChange = 'grant';
const profileChange = 'profile';
const oauthChange = 'oauth';
const schemaChange = 'schema';
const destinationChange = 'destination';
const tariffChange = 'tariff';
const allowanceChange = 'allowance';
const budgetRoot = 'root';
const stopRequest = 'stop';
const blockTool = 'block';
const askMember = 'ask';
const credentialUid = 'credential_uid';
const credentialRevision = 'credential_version';
const workerLease = 'lease';
const accountSelected = 'connection.selected';
const clearChoice = 'clear';
const memberRemoved = 'member.removed';
const membershipRemoved = 'team.member_removed';
const settingsChanged = 'assistant.settings_changed';
const grantRevoked = 'grant.revoked';
const toolModeSet = 'mcp.tool_mode_set';
const connectionRefreshed = 'connection.refreshed';
const bearerRotated = 'bearer_rotation';
const configurationRecorded = 'mcp.oauth_configuration_recorded';
const configurationChanging = 'changing';
const toolsChanged = 'mcp.tools_changed';
const serverRegistered = 'mcp.server_registered';
const remoteServer = 'remote';
const serverDiscovered = 'mcp.server_discovered';
const allowanceSet = 'budget.root_allowance_set';
const rootStopped = 'budget.root_stopped';
const ceilingReached = 'ceiling_stop';
const stopRequested = 'routine.run_stop_requested';
const sendAuthorised = 'routine.run_send_authorised';
const credentialChanged = 'credential_changed';
const optInChange = 'opt-in';
const permittedCall = 'allow';
const activationAdmitted = 'routine.run_activation_admitted';
const deletedCredential = 'deleted';
const changedVersion = 'changed';
const deletedAfterRemoval = 'deleted-and-access-lost';
const accessRemoved = 'access-lost';
const secondVersion = '2';
const deadlineExpired = 'deadline';
const releaseAuthorised = 'routine.run_send_release_authorised';
const conflictingWrite = 'conflict';
const workerLost = 'worker';
const pauseRequest = 'pause';
const missingLink = 'missing';
const wrongThreadId = 'thread';
const computerIdentity = 'computer';
const nextThread = 'native-2';
const installation = 'test';
const workerId = 'routine-worker';
const ordersRoutine = 'orders';
const routineOccurrence = 'occurrence';
const salesTeam = 'sales';
const providerModel = 'gpt-6.1-sol';
const companyServer = 'odoo';
const computerStream = 'computer-sales-assistant';
const budgetStream = 'budget-test';

type Options = Parameters<typeof createRoutineComposition>[0];

beforeEach(setup);
afterEach(cleanup);

/** Distinguish actual work from a handshake or stop request. */
function isTurn(frame: z.infer<typeof savedEventFields>)
{
  return frame['type'] === SessionFrame.Turn;
}

/** Refuse company approval for a different occurrence, allowance or Computer. */
async function wrongCompanyPreflightIdentity(
  field: typeof occurrenceField | typeof rootField | typeof computerGenerationField)
{
  async function companyPreflight(
    run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {
    const company = await syntheticCompanyPreflight(run, computerGeneration);
    if (field === occurrenceField)
      company.occurrenceId = 'another-occurrence';
    if (field === rootField)
      company.rootId = 'another-root';
    if (field === computerGenerationField)
      company.computerGeneration += 1;
    return company;
  }
  const composition = compose({ enabled: true, companyPreflight });
  const sendCheck = expect(await composition.send(preparedComputer.wake));
  sendCheck.toEqual({ status: unconfirmedSend });
  const savedCheck = expect(await saved(allowanceSet, budgetStream));
  savedCheck.toEqual([]);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
}
it.each([occurrenceField, rootField, computerGenerationField] as const)(
  'refuses a company preflight with another %s before reserving money',
  wrongCompanyPreflightIdentity);

/** Verify exactly one prepared conversation, start and allowance. */
async function assertCounts(threadId = firstThread)
{
  assert.equal((await saved(SharedEvent.ConversationCreated, `conversation-${conversationId}`)).length, 1);
  assert.equal((await saved(SharedEvent.MessagePosted, `conversation-${conversationId}`)).length, 1);
  assert.equal((await saved(allowanceSet, budgetStream)).length, 1);
  assert.equal((await saved(activationAdmitted, RoutineExample.RoutineStream)).length, 1);
  const sendAuthorisations = await saved(sendAuthorised, RoutineExample.RoutineStream);
  assert.equal(sendAuthorisations.length, 1);
  assert.equal((await saved(releaseAuthorised, RoutineExample.RoutineStream)).length, 1);
  const dataCheck = expect(sendAuthorisations[0]!.event.data);
  dataCheck.toMatchObject({
    configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1',
  });
  const root = actor.state.roots[0]!;
  const rootCheck = expect(root);
  rootCheck.toMatchObject({ payingGroupId: salesTeam, allowanceCents: 1000, threadId });
  const rootTotalsCheck = expect(rootTotals(actor.state, root.rootId));
  rootTotalsCheck.toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
  const rows = await history(nats.store, `conversation-${conversationId}`, installation);
  expectRoutineInput(rows);
}

/** Deliver concurrent retries to the same native thread only once. */
async function reachesPreparedThread()
{
  const invocation = compose();

  /** Return the bridge connected to the requested assistant. */
  async function wake(assistantId: string)
  {
    advanceWake();
    holdFixtureClock();
    return preparedComputer.wake(assistantId);
  }
  const results = await Promise.all([
    invocation.send(wake), invocation.send(wake),
  ]);
  const deliveryResults = expect(results);
  deliveryResults.toContainEqual({ status: sentTurn });
  await until(preparedComputer.executed);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([firstThread]);
  await assertCounts();
  const root = actor.state.roots[0]!;
  const call = { requesterId: ActorId.Alice, conversationId, turnId,
    assistantId: RoutineExample.AssistantId, payingGroupId: salesTeam, threadId: firstThread,
    computerId: computerIdentity, generation: 1, model: providerModel, priceTableId,
    contextDigest: '0'.repeat(64) };
  const hold = await actor.beginCall(call, undefined, undefined, root.rootId);
  await actor.uncertain(hold, 'settle_timeout');
  const before = await nats.store.head();
  await nats.stop();
  await nats.restart();
  const composeCheck = expect(await sendPrepared(preparedComputer.wake));
  composeCheck.toEqual({ status: unconfirmedSend });
  assert.equal(await nats.store.head(), before);
  assert.equal(preparedComputer.nativeStarts, 1);
  const rootTotalsCheck = expect(rootTotals(actor.state, root.rootId));
  rootTotalsCheck.toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
}
it('sends one checked due to its native thread, despite duplicate invocation and restart',
  reachesPreparedThread);

/** Verify the saved company credentials through the real delivery path. */
async function productionCompanyDelivery()
{
  holdFixtureClock();
  const signal = new AbortController();
  function requireLeader()
  {
    return Promise.resolve();
  }
  const owner = bindRoutineBudgetOwner(actor, nats.store, installation, signal.signal, requireLeader);
  const identity = { silo: installation, binding, workerId, now: clock };
  const companyOptions = { loadConfiguration: company.loadConfiguration,
    custody: { recover: company.recover } };
  const due = { status: confirmedTurn, executionAvailable: false,
    routineId: ordersRoutine, occurrenceId: routineOccurrence, turnId } as const;
  const leadership = { signal: signal.signal, checkCurrent };
  const budget = { actor, owner };
  const disabled = createRoutineCompanyDelivery(companyOptions, nats.store, identity,
    budget, preparedComputer.wake);
  const disabledCheck = expect(await disabled(due, leadership));
  disabledCheck.toEqual({ status: unconfirmedSend });
  const replay = createRoutineCompanyDelivery({ ...companyOptions, enabled: true, replay: true },
    nats.store, identity, budget, preparedComputer.wake);
  const replayCheck = expect(await replay(due, leadership));
  replayCheck.toEqual({ status: unconfirmedSend });
  const framesCheck = expect(preparedComputer.frames);
  framesCheck.toEqual([]);
  const recoverCheck = expect(company.recover);
  recoverCheck.not.toHaveBeenCalled();
  const prepared = await routineSession.loadRoutinePreparation(nats.store, worker(), input);
  const profileRows = await history(nats.store, 'connection-company:odoo:orders-bot', installation);
  assert.equal(foldCompanyConnection(profileRows).status, 'verified');
  const choiceRows = await history(nats.store, 'connection-selection-alice-odoo', installation);
  const choice = foldConnectionSelection(choiceRows).selected!;
  assert.notEqual(choice, null);
  const readProfile = readCurrentCompanyProfile(companyOptions.custody);
  const selection = await companySelectionFacts(nats.store, installation, choice,
    company.loadConfiguration, readProfile);
  assert.equal(selection.available, true);
  const preflight = routineCompanyPreflightFromCustody(nats.store, binding, installation,
    company.loadConfiguration, companyOptions.custody);
  const preflightCheck = expect(await preflight(prepared.run, 1));
  preflightCheck.toMatchObject({
    occurrenceId: routineOccurrence, rootId });
  const enabled = createRoutineCompanyDelivery({ ...companyOptions, enabled: true },
    nats.store, identity, budget, preparedComputer.wake);
  const enabledCheck = expect(await enabled(due, leadership));
  enabledCheck.toEqual({ status: sentTurn });
  await until(preparedComputer.executed);
  const retryCheck = expect(await enabled(due, leadership));
  retryCheck.toEqual({ status: unconfirmedSend });
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([firstThread]);
  const recoveryAfterSend = expect(company.recover);
  recoveryAfterSend.toHaveBeenCalled();
  const turns = preparedComputer.frames.filter(isTurn);
  assert.equal(turns.length, 1);
  const responseCheck = expect(turns[0]);
  responseCheck.toMatchObject({ requesterId: ActorId.Alice, rootId,
    conversationId, messageId, id: turnId, assistantId: RoutineExample.AssistantId,
    executionMode: Execution.Restricted });
  const authorisations = await saved(sendAuthorised, RoutineExample.RoutineStream);
  assert.equal(authorisations.length, 1);
  const dataCheck = expect(authorisations[0]!.event.data);
  dataCheck.toMatchObject({ custodyRecordVersion: '1' });
  signal.abort();
}
it('binds the saved company profile to one enabled automatic native delivery',
  productionCompanyDelivery);

type LateCompanyChange = typeof choiceChange | typeof memberResource | typeof teamResource | typeof assistantResource | typeof grantChange |
  typeof profileChange | typeof oauthChange | typeof schemaChange | typeof destinationChange | typeof tariffChange | typeof allowanceChange |
  typeof budgetRoot | typeof stopRequest | typeof blockTool | typeof askMember |
  typeof credentialUid | typeof credentialRevision | typeof workerLease;

/** Invalidate one part of the approval before delivery. */
async function recordLateCompanyChange(kind: LateCompanyChange)
{
  if (kind === workerLease) {
    releaseOwnership();
    return;
  }
  if (kind === credentialUid || kind === credentialRevision) {
    const identity = { reference: 'synthetic', uid: 'uid', resourceVersion: '1' };
    if (kind === credentialUid)
      identity.uid = 'other-uid';
    if (kind === credentialRevision)
      identity.resourceVersion = secondVersion;
    company.recover.mockResolvedValue({ status: recoveredSecret, identity });
    return;
  }
  let subject: string;
  let type: string;
  let data: EventPayload;
  let commandId = `late-${kind}`;
  let eventId = commandId;
  if (kind === choiceChange) {
    subject = 'connection-selection-alice-odoo';
    type = accountSelected;
    data = { action: clearChoice, userId: ActorId.Alice, serverId: companyServer,
      connectionId: 'installed', expectedSequence: 1 };
    commandId = clearChoice;
    eventId = connectionOperationId(installation, subject, commandId);
  } else if (kind === memberResource) {
    subject = RoutineExample.MemberStream;
    type = memberRemoved;
    data = { memberId: ActorId.Alice, removedBy: AccessRole.Admin };
  } else if (kind === teamResource) {
    subject = 'team-sales';
    type = membershipRemoved;
    data = { teamId: salesTeam, memberId: ActorId.Alice, removedBy: AccessRole.Admin };
  } else if (kind === assistantResource) {
    subject = 'assistant-sales-assistant';
    type = settingsChanged;
    data = { assistantId: RoutineExample.AssistantId, changedBy: ActorId.Alice,
      changedFields: [activeRoutine], active: false };
  } else if (kind === grantChange) {
    subject = grantStream(GrantResource.ToolServer, companyServer);
    type = grantRevoked;
    data = { resourceType: GrantResource.ToolServer, resourceId: companyServer,
      granteeKind: memberResource, granteeId: ActorId.Alice, revokedBy: AccessRole.Admin };
  } else if (kind === blockTool || kind === askMember) {
    subject = 'mcp-odoo';
    type = toolModeSet;
    data = { serverId: companyServer, connectionId: 'installed', toolName: readTool,
      toolRevision: company.tool.revision, mode: kind, setBy: AccessRole.Admin };
  } else if (kind === profileChange) {
    subject = 'connection-company:odoo:orders-bot';
    type = connectionRefreshed;
    const rows = await history(nats.store, subject, installation);
    const saved = foldCompanyConnection(rows).data!;
    commandId = 'rotate';
    eventId = connectionOperationId(installation, subject, commandId);
    const activation = { ...saved.activation,
      reason: bearerRotated, generation: 2, uid: 'rotated-uid', resourceVersion: secondVersion,
      operationId: eventId, expectedSequence: rows.at(-1)!.sequence };
    Reflect.deleteProperty(activation, 'account');
    Reflect.deleteProperty(activation, 'configurationDigest');
    data = { ...saved, secretRef: 'secret:rotated', activation };
  } else if (kind === oauthChange) {
    subject = 'mcp-odoo';
    type = configurationRecorded;
    data = { serverId: companyServer, changeId: '00000000-0000-4000-8000-000000000001',
      status: configurationChanging };
  } else if (kind === schemaChange) {
    subject = 'mcp-odoo';
    type = toolsChanged;
    data = { serverId: companyServer, previousSchemaDigest: company.tool.schemaDigest,
      newSchemaDigest: 'f'.repeat(64) };
  } else if (kind === destinationChange) {
    subject = 'mcp-odoo';
    type = serverRegistered;
    data = { serverId: companyServer, kind: remoteServer, locator: 'https://other.test/mcp',
      registeredBy: AccessRole.Admin };
  } else if (kind === tariffChange) {
    subject = 'mcp-odoo';
    type = serverDiscovered;
    const rows = await history(nats.store, subject, installation);
    function isDiscovery(row: typeof rows[number])
    {
      return row.event.type === type;
    }
    const previous = rows.find(isDiscovery)!;
    const payload = savedEventFields.parse(previous.event.data);
    const toolList = z.array(savedEventFields);
    const reported = toolList.parse(payload['tools']);
    /** Change only the price so the send check sees a different tariff. */
    function raiseReadPrice(tool: (typeof reported)[number])
    {
      if (tool['name'] === readTool)
        return { ...tool, costCents: 1 };
      return tool;
    }
    const tools = reported.map(raiseReadPrice);
    data = { ...payload, tools };
  } else if (kind === allowanceChange) {
    subject = budgetStream;
    type = allowanceSet;
    const rows = await history(nats.store, subject, installation);
    function isAllowance(row: typeof rows[number])
    {
      return row.event.type === type;
    }
    const previous = rows.find(isAllowance)!;
    const payload = savedEventFields.parse(previous.event.data);
    data = { ...payload, allowanceCents: 999 };
  } else if (kind === budgetRoot) {
    subject = budgetStream;
    type = rootStopped;
    data = { rootId: actor.state.roots[0]!.rootId, reason: ceilingReached,
      stopId: 'late-root-stop' };
  } else {
    subject = RoutineExample.RoutineStream;
    type = stopRequested;
    const example = getEventDefinition(type)!.example;
    const payload = savedEventFields.parse(example);
    data = { ...payload, routineId: ordersRoutine, occurrenceId: routineOccurrence,
      rootId, conversationId, messageId, turnId };
  }
  const changed = record(eventId, subject, type, data);
  changed.commandId = commandId;
  if (kind === choiceChange || kind === profileChange || kind === stopRequest || kind === assistantResource) {
    changed.principal = { kind: MessageField.Human, id: ActorId.Alice };
  }
  await nats.seed([changed]);
}

/** Reject a change on either side of the recorded authorisation. */
async function refusesCompanyChange(kind: LateCompanyChange, afterAuthorisation: boolean)
{
  holdFixtureClock();
  const signal = new AbortController();
  function requireLeader()
  {
    return Promise.resolve();
  }
  const owner = bindRoutineBudgetOwner(actor, nats.store, installation, signal.signal, requireLeader);
  const identity = { silo: installation, binding, workerId, now: clock };
  const options = { enabled: true, loadConfiguration: company.loadConfiguration,
    custody: { recover: company.recover } };
  const due = { status: confirmedTurn, executionAvailable: false,
    routineId: ordersRoutine, occurrenceId: routineOccurrence, turnId } as const;
  const leadership = { signal: signal.signal, checkCurrent };
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  async function changeAtAuthorisation(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === sendAuthorised && !changed && !afterAuthorisation) {
      changed = true;
      await recordLateCompanyChange(kind);
    }
    const result = await append(...supplied);
    if (proposed.type === sendAuthorised && !changed &&
        afterAuthorisation && result.status === WorkStatus.Appended) {
      changed = true;
      await recordLateCompanyChange(kind);
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changeAtAuthorisation);
  const budget = { actor, owner };
  const deliver = createRoutineCompanyDelivery(options, nats.store, identity,
    budget, preparedComputer.wake);
  const deliverCheck = expect(await deliver(due, leadership));
  deliverCheck.toEqual({ status: unconfirmedSend });
  assert.equal(changed, true);
  const authorisations = await saved(sendAuthorised, RoutineExample.RoutineStream);
  assert.equal(authorisations.length, afterAuthorisation ? 1 : 0);
  const filterCheck = expect(preparedComputer.frames.filter(isTurn));
  filterCheck.toEqual([]);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  signal.abort();
}

/** Change the selected fact before approval is saved. */
function refusesLateCompanyChange(kind: LateCompanyChange)
{
  return refusesCompanyChange(kind, false);
}

/** Invalidate an authorisation that has just been saved. */
function refusesAfterCompanyAuthorisation(kind: LateCompanyChange)
{
  return refusesCompanyChange(kind, true);
}
it.each<LateCompanyChange>([choiceChange, memberResource, teamResource, assistantResource, grantChange,
  profileChange, oauthChange, schemaChange, destinationChange, tariffChange, allowanceChange, budgetRoot, stopRequest,
  credentialUid, credentialRevision, workerLease])(
  'refuses a late %s change before authorising company delivery',
  refusesLateCompanyChange);
it.each<LateCompanyChange>([choiceChange, memberResource, teamResource, assistantResource, grantChange,
  profileChange, oauthChange, schemaChange, destinationChange, tariffChange, allowanceChange, budgetRoot, stopRequest,
  credentialUid, credentialRevision, workerLease])(
  'refuses a late %s change before releasing company delivery',
  refusesAfterCompanyAuthorisation);

/** Stop the allowance if the saved credential changes before use. */
async function refusesChangedCredentialBeforeUse()
{
  holdFixtureClock();
  const signal = new AbortController();
  function requireLeader()
  {
    return Promise.resolve();
  }
  const owner = bindRoutineBudgetOwner(actor, nats.store, installation, signal.signal, requireLeader);
  const identity = { silo: installation, binding, workerId, now: clock };
  const options = { enabled: true, loadConfiguration: company.loadConfiguration,
    custody: { recover: company.recover } };
  const due = { status: confirmedTurn, executionAvailable: false,
    routineId: ordersRoutine, occurrenceId: routineOccurrence, turnId } as const;
  const leadership = { signal: signal.signal, checkCurrent };
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  async function changeAfterAuthorisation(...supplied: Parameters<typeof append>)
  {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === sendAuthorised && result.status === WorkStatus.Appended) {
      company.recover.mockResolvedValue({ status: recoveredSecret, identity: {
        reference: 'synthetic', uid: 'uid', resourceVersion: secondVersion } });
      changed = true;
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changeAfterAuthorisation);
  const budget = { actor, owner };
  const deliver = createRoutineCompanyDelivery(options, nats.store, identity,
    budget, preparedComputer.wake);
  const deliverCheck = expect(await deliver(due, leadership));
  deliverCheck.toEqual({ status: unconfirmedSend });
  assert.equal(changed, true);
  assert.equal((await saved(sendAuthorised, RoutineExample.RoutineStream)).length, 1);
  const stops = await saved(stopRequested, RoutineExample.RoutineStream);
  assert.equal(stops.length, 1);
  const dataCheck = expect(stops[0]!.event.data);
  dataCheck.toMatchObject({ reason: credentialChanged });
  const filterCheck = expect(preparedComputer.frames.filter(isTurn));
  filterCheck.toEqual([]);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  signal.abort();
}
it('records changed custody after authorisation and before native release',
  refusesChangedCredentialBeforeUse);

/** Change the profile while the Computer starts its private thread. */
async function changedCompanyDuringPreparation(kind: typeof profileChange | typeof optInChange)
{
  let current = true;
  let confirmed = 0;
  const prepare = preparedComputer.link.prepareRoutineThread;
  async function changeAfterNativeStart(...args: Parameters<typeof prepare>)
  {
    const threadId = await prepare(...args);
    current = false;
    return threadId;
  }
  const prepareSpy = vi.spyOn(preparedComputer.link, 'prepareRoutineThread');
  prepareSpy.mockImplementation(changeAfterNativeStart);
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {

    /** Keep the test account available unless a case replaces the reader. */
    function confirmCurrent()
    {
      confirmed += 1;
      if (!current)
        return Promise.reject(new Error(`${kind} changed`));
      return Promise.resolve();
    }
    const company = { occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse };
    return Promise.resolve(company);
  }
  const composition = compose({ enabled: true, companyPreflight });
  const sendCheck = expect(await composition.send(preparedComputer.wake));
  sendCheck.toEqual({ status: unconfirmedSend });
  assert.equal(preparedComputer.nativeStarts, 1);
  assert.ok(confirmed > 0);
  const savedCheck = expect(await saved(allowanceSet, budgetStream));
  savedCheck.toEqual([]);
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
}
it.each([profileChange, optInChange] as const)(
  'refuses %s change during native preparation before allowance',
  changedCompanyDuringPreparation);

/** Recheck the account after reserving money. */
async function refusesCompanyChangeAfterAllowance(kind: typeof profileChange | typeof optInChange)
{
  let current = true;
  let confirmed = 0;
  let rejectedCurrentChecks = 0;
  let changedAfterAllowance = false;
  function matchesRoutineRoot(root: typeof actor.state.roots[number])
  {
    return root.conversationId === conversationId && root.turnId === turnId;
  }
  function allowanceIsAllocated()
  {
    return actor.state.roots.some(matchesRoutineRoot);
  }
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {

    /** Keep the test account available unless a case replaces the reader. */
    function confirmCurrent()
    {
      confirmed += 1;
      if (!current) {
        rejectedCurrentChecks += 1;
        return Promise.reject(new Error(`${kind} changed`));
      }
      if (allowanceIsAllocated()) {
        current = false;
        changedAfterAllowance = true;
      }
      return Promise.resolve();
    }
    const company = { occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse };
    return Promise.resolve(company);
  }
  const composition = compose({ enabled: true, companyPreflight });
  const sendCheck = expect(await composition.send(preparedComputer.wake));
  sendCheck.toEqual({ status: unconfirmedSend });
  assert.equal((await saved(allowanceSet, budgetStream)).length, 1);
  assert.equal(changedAfterAllowance, true);
  assert.equal(current, false);
  assert.ok(confirmed > 0);
  assert.ok(rejectedCurrentChecks > 0);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
}
it.each([profileChange, optInChange] as const)(
  'refuses %s change after allowance and before sending',
  refusesCompanyChangeAfterAllowance);

/** Block the tool while the request is being admitted. */
async function refusesToolPolicyChangeDuringAdmission()
{
  const serverSubject = 'mcp-company-routine';
  const initial = record('initial-policy', serverSubject, toolModeSet, {
    serverId: 'company-routine', connectionId: 'installed', toolName: readTool,
    toolRevision: 'a'.repeat(64), mode: permittedCall, setBy: AccessRole.Admin,
  });
  await nats.seed([initial]);
  const initialPosition = await nats.store.head(serverSubject);
  const append = nats.store.append.bind(nats.store);
  let changedDuringAdmission = false;
  async function changePolicyAfterAdmission(...supplied: Parameters<typeof append>)
  {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === activationAdmitted &&
        result.status === WorkStatus.Appended) {
      const blocked = record('blocked-policy', serverSubject, toolModeSet, {
        serverId: 'company-routine', connectionId: 'installed', toolName: readTool,
        toolRevision: 'a'.repeat(64), mode: blockTool, setBy: AccessRole.Admin,
      });
      await nats.seed([blocked]);
      changedDuringAdmission = true;
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changePolicyAfterAdmission);
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {

    /** Keep the test account available unless a case replaces the reader. */
    async function confirmCurrent()
    {
      const position = await nats.store.head(serverSubject);
      if (position !== initialPosition)
        throw new Error('Tool policy changed');
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse });
  }
  const composition = compose({ enabled: true, companyPreflight });
  const sendCheck = expect(await composition.send(preparedComputer.wake));
  sendCheck.toEqual({ status: unconfirmedSend });
  assert.equal(changedDuringAdmission, true);
  const filterCheck = expect(preparedComputer.frames.filter(isTurn));
  filterCheck.toEqual([]);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
}
it('refuses a tool policy blocked while activation admission is saved',
  refusesToolPolicyChangeDuringAdmission);

/** Recheck the saved account during authorisation. */
async function refusesCompanyChangeInsideSendAuthorisation()
{
  const append = nats.store.append.bind(nats.store);
  let authorisingSend = false;
  let changed = false;
  async function trackSendAuthorisation(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === sendAuthorised)
      authorisingSend = true;
    try {
      return await append(...supplied);
    } finally {
      authorisingSend = false;
    }
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(trackSendAuthorisation);
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {

    /** Keep the test account available unless a case replaces the reader. */
    async function confirmCurrent()
    {
      if (!authorisingSend || changed)
        return;
      const blocked = record('send-policy-blocked', 'mcp-send-policy', toolModeSet, {
        serverId: 'send-policy', connectionId: 'installed', toolName: readTool,
        toolRevision: 'a'.repeat(64), mode: blockTool, setBy: AccessRole.Admin,
      });
      await nats.seed([blocked]);
      changed = true;
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse });
  }
  try {
    const composition = compose({ enabled: true, companyPreflight });
    const sendCheck = expect(await composition.send(preparedComputer.wake));
    sendCheck.toEqual({ status: unconfirmedSend });
    assert.equal(changed, true);
    const savedCheck = expect(await saved(sendAuthorised, RoutineExample.RoutineStream));
    savedCheck.toEqual([]);
    const filterCheck = expect(preparedComputer.frames.filter(isTurn));
    filterCheck.toEqual([]);
  } finally {
    spy.mockRestore();
  }
}
it('refuses a company change inside the conditional send authorisation',
  refusesCompanyChangeInsideSendAuthorisation);

/** Block an OAuth edit still in progress at the last check. */
async function refusesUnfinishedOAuthEditInsideSendAuthorisation()
{
  const append = nats.store.append.bind(nats.store);
  let authorisingSend = false;
  let editStarted = false;
  async function trackSendAuthorisation(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === sendAuthorised)
      authorisingSend = true;
    try {
      return await append(...supplied);
    } finally {
      authorisingSend = false;
    }
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(trackSendAuthorisation);
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {

    /** Keep the test account available unless a case replaces the reader. */
    async function confirmCurrent()
    {
      if (!authorisingSend || editStarted)
        return;
      const changing = record('oauth-edit-started', 'mcp-company-routine',
        configurationRecorded, { serverId: 'company-routine',
          changeId: '00000000-0000-4000-8000-000000000001', status: configurationChanging });
      await nats.seed([changing]);
      editStarted = true;
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse });
  }
  try {
    const composition = compose({ enabled: true, companyPreflight });
    const sendCheck = expect(await composition.send(preparedComputer.wake));
    sendCheck.toEqual({ status: unconfirmedSend });
    assert.equal(editStarted, true);
    const savedCheck = expect(await saved(sendAuthorised, RoutineExample.RoutineStream));
    savedCheck.toEqual([]);
    const filterCheck = expect(preparedComputer.frames.filter(isTurn));
    filterCheck.toEqual([]);
    const changes = await saved(configurationRecorded, 'mcp-company-routine');
    assert.equal(changes.length, 1);
    const dataCheck = expect(changes[0]!.event.data);
    dataCheck.toMatchObject({ status: configurationChanging });
  } finally {
    spy.mockRestore();
  }
}
it('refuses an unfinished OAuth edit during the guarded send authorisation',
  refusesUnfinishedOAuthEditInsideSendAuthorisation);

/** Recheck the credential if access changes after the final read. */
async function refusesCredentialChangeAfterFinalRead(
  kind: typeof deletedCredential | typeof changedVersion | typeof deletedAfterRemoval | typeof accessRemoved)
{
  let resourceVersion: string | undefined = '1';
  let changedAfterRead = false;
  let toolCalls = 0;
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {

    /** Keep the test account available unless a case replaces the reader. */
    function confirmCurrent()
    {
      // Keep the final authorisation read at the old version in this schedule.
      return Promise.resolve();
    }

    /** Return the version approved during preparation. */
    function confirmCredentialUse(authorisedVersion: string)
    {
      if (resourceVersion !== authorisedVersion)
        throw new Error('Credential changed');
      toolCalls += 1;
      return Promise.resolve(authorisedVersion);
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64),
      custodyRecordVersion: '1', confirmCurrent, confirmCredentialUse });
  }
  const append = nats.store.append.bind(nats.store);
  async function changeBetweenReadAndPublication(...supplied: Parameters<typeof append>)
  {
    const command = supplied[0];
    const proposed = proposedEvent.parse(command.event);
    if (proposed.type !== sendAuthorised || !command.checkAccess) {
      return append(...supplied);
    }
    const checkAccess = command.checkAccess;
    async function checkThenChange()
    {
      await checkAccess();
      if (kind !== accessRemoved) {
        resourceVersion = kind === changedVersion ? secondVersion : undefined;
      }
      if (kind === deletedAfterRemoval || kind === accessRemoved) {
        releaseOwnership();
      }
      changedAfterRead = true;
    }
    return append({ ...command, checkAccess: checkThenChange });
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(changeBetweenReadAndPublication);
  try {
    const composition = compose({ enabled: true, companyPreflight });
    const sendCheck = expect(await composition.send(preparedComputer.wake));
    sendCheck.toEqual({ status: unconfirmedSend });
    assert.equal(changedAfterRead, true);
    assert.equal((await saved(sendAuthorised, RoutineExample.RoutineStream)).length, 1);
    const stops = await saved(stopRequested, RoutineExample.RoutineStream);
    if (kind === accessRemoved) {
      const stopsCheck = expect(stops);
      stopsCheck.toEqual([]);
      assert.equal(toolCalls, 1);
    } else {
      assert.equal(stops.length, 1);
      const dataCheck = expect(stops[0]!.event.data);
      dataCheck.toMatchObject({ reason: credentialChanged });
      assert.equal(toolCalls, 0);
    }
    const filterCheck = expect(preparedComputer.frames.filter(isTurn));
    filterCheck.toEqual([]);
  } finally {
    spy.mockRestore();
  }
}
it.each([deletedCredential, changedVersion, deletedAfterRemoval, accessRemoved] as const)(
  'refuses a credential %s after the final read and before publication',
  refusesCredentialChangeAfterFinalRead);

/** Pause the last credential read while invalidating the request. */
async function refusesChangeDuringFinalCustodyRead(
  kind: typeof stopRequest | typeof grantChange | typeof blockTool | typeof askMember | typeof deadlineExpired)
{
  holdFixtureClock();
  const waiting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const grantSubject = grantStream(GrantResource.ToolServer, companyServer);
  const grantPosition = await nats.store.head(grantSubject);
  const toolPosition = await nats.store.head('mcp-odoo');
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {

    /** Keep the test account available unless a case replaces the reader. */
    async function confirmCurrent()
    {
      const currentGrant = await nats.store.head(grantSubject);
      const currentTool = await nats.store.head('mcp-odoo');
      if (currentGrant !== grantPosition || currentTool !== toolPosition) {
        throw new Error('Company access changed');
      }
    }

    /** Return the version approved during preparation. */
    async function confirmCredentialUse(authorisedVersion: string)
    {
      assert.equal(authorisedVersion, '1');
      waiting.resolve();
      await resume.promise;
      return authorisedVersion;
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64),
      custodyRecordVersion: '1', confirmCurrent, confirmCredentialUse });
  }
  const options = { enabled: true, companyPreflight };
  const sending = sendPrepared(preparedComputer.wake, options);
  try {
    await waiting.promise;
    if (kind === deadlineExpired) {
      const expired = performance.now() + 10_000;
      function pastDeadline()
      {
        return expired;
      }
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockImplementation(pastDeadline);
    } else {
      await recordLateCompanyChange(kind);
    }
  } finally {
    resume.resolve();
  }
  const sendingCheck = expect(await sending);
  sendingCheck.toEqual({ status: unconfirmedSend });
  assert.equal((await saved(sendAuthorised, RoutineExample.RoutineStream)).length, 1);
  const savedCheck = expect(await saved(releaseAuthorised, RoutineExample.RoutineStream));
  savedCheck.toEqual([]);
  const filterCheck = expect(preparedComputer.frames.filter(isTurn));
  filterCheck.toEqual([]);
}
it.each([stopRequest, grantChange, blockTool, askMember, deadlineExpired] as const)(
  'refuses %s during the final custody read',
  refusesChangeDuringFinalCustodyRead);

/** Check for a stop or loss of access during credential recovery. */
async function refusesChangeDuringCustodyRecovery(kind: typeof stopRequest | typeof grantChange | typeof blockTool)
{
  holdFixtureClock();
  const waiting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let readingFinalCredential = false;
  async function holdRecovery(): ReturnType<typeof company.recover>
  {
    if (readingFinalCredential) {
      waiting.resolve();
      await resume.promise;
    }
    return { status: recoveredSecret, identity: {
      reference: 'synthetic', uid: 'uid', resourceVersion: '1' } };
  }
  company.recover.mockImplementation(holdRecovery);
  const custody = { recover: company.recover };
  const nativePreflight = routineCompanyPreflightFromCustody(nats.store, binding, installation,
    company.loadConfiguration, custody);
  async function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number)
  {
    const checked = await nativePreflight(run, computerGeneration);

    /** Keep the test account available unless a case replaces the reader. */
    async function confirmCurrent()
    {
      await checked.confirmCurrent();
    }

    /** Return the version approved during preparation. */
    async function confirmCredentialUse(authorisedVersion: string)
    {
      readingFinalCredential = true;
      return checked.confirmCredentialUse(authorisedVersion);
    }
    return { ...checked, confirmCurrent, confirmCredentialUse };
  }
  const options = { enabled: true, companyPreflight };
  const sending = sendPrepared(preparedComputer.wake, options);
  try {
    await waiting.promise;
    await recordLateCompanyChange(kind);
  } finally {
    resume.resolve();
  }
  const sendingCheck = expect(await sending);
  sendingCheck.toEqual({ status: unconfirmedSend });
  assert.equal((await saved(sendAuthorised, RoutineExample.RoutineStream)).length, 1);
  const savedCheck = expect(await saved(releaseAuthorised, RoutineExample.RoutineStream));
  savedCheck.toEqual([]);
  const filterCheck = expect(preparedComputer.frames.filter(isTurn));
  filterCheck.toEqual([]);
}
it.each([stopRequest, grantChange, blockTool] as const)(
  'refuses saved %s while credential recovery is pending',
  refusesChangeDuringCustodyRecovery);

/** Require valid permission immediately before recording the release. */
async function refusesChangeBeforeReleaseAppend(kind: typeof stopRequest | typeof grantChange | typeof blockTool)
{
  holdFixtureClock();
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  let releaseConflict = false;
  async function changeBeforeRelease(...supplied: Parameters<typeof append>)
  {
    const command = supplied[0];
    const proposed = proposedEvent.parse(command.event);
    if (proposed.type !== releaseAuthorised || !command.checkAccess) {
      return append(...supplied);
    }
    const originalCheck = command.checkAccess;
    async function changeAfterAccessCheck()
    {
      await originalCheck();
      changed = true;
      await recordLateCompanyChange(kind);
    }
    const result = await append({ ...command, checkAccess: changeAfterAccessCheck });
    releaseConflict = result.status === conflictingWrite;
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changeBeforeRelease);
  const composeCheck = expect(await sendPrepared(preparedComputer.wake));
  composeCheck.toEqual({ status: unconfirmedSend });
  assert.equal(changed, true);
  assert.equal(releaseConflict, true);
  const savedCheck = expect(await saved(releaseAuthorised, RoutineExample.RoutineStream));
  savedCheck.toEqual([]);
  const filterCheck = expect(preparedComputer.frames.filter(isTurn));
  filterCheck.toEqual([]);
}
it.each([stopRequest, grantChange, blockTool] as const)(
  'conflicts with saved %s before the release append and sends no turn',
  refusesChangeBeforeReleaseAppend);

/** Respect a stop saved after release was authorised. */
async function stopsAfterReleaseAppend()
{
  holdFixtureClock();
  const composeCheck = expect(await sendPrepared(preparedComputer.wake));
  composeCheck.toEqual({ status: sentTurn });
  await until(preparedComputer.executed);
  const release = await saved(releaseAuthorised, RoutineExample.RoutineStream);
  assert.equal(release.length, 1);
  await recordLateCompanyChange(stopRequest);
  const stop = await saved(stopRequested, RoutineExample.RoutineStream);
  assert.equal(stop.length, 1);
  assert.ok(stop[0]!.sequence > release[0]!.sequence);
  await preparedComputer.link.routines.poll(conversationId);
  function hasStopFrame()
  {
    function isStop(frame: z.infer<typeof savedEventFields>)
    {
      return frame['type'] === stopRequest && frame['turnId'] === turnId;
    }
    assert.equal(preparedComputer.frames.some(isStop), true);
  }
  await vi.waitFor(hasStopFrame, { timeout: 2000 });
  function interruptedNativeTurn()
  {
    const interruptedThreadsCheck = expect(preparedComputer.interruptedThreads);
    interruptedThreadsCheck.toEqual([firstThread]);
  }
  await vi.waitFor(interruptedNativeTurn, { timeout: 2000 });
}
it('stops and records a running turn when Stop follows the release append',
  stopsAfterReleaseAppend);

/** Keep a late reply from authorising a send after the deadline. */
async function refusesLateReleaseAppendReply()
{
  const clockSpy = holdFixtureClock();
  const fixedStart = performance.now();
  let elapsed = 0;
  function delayedClock()
  {
    return fixedStart + elapsed;
  }
  clockSpy.mockImplementation(delayedClock);
  const append = nats.store.append.bind(nats.store);
  let releaseReplyDelayed = false;
  async function delayReleaseReply(...supplied: Parameters<typeof append>)
  {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === releaseAuthorised) {
      elapsed += 2001;
      releaseReplyDelayed = true;
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(delayReleaseReply);
  const composeCheck = expect(await sendPrepared(preparedComputer.wake));
  composeCheck.toEqual({ status: unconfirmedSend });
  assert.equal(releaseReplyDelayed, true);
  assert.equal((await saved(releaseAuthorised, RoutineExample.RoutineStream)).length, 1);
  const filterCheck = expect(preparedComputer.frames.filter(isTurn));
  filterCheck.toEqual([]);
}
it('does not send when the release append reply arrives after the access deadline',
  refusesLateReleaseAppendReply);

/** Require disabled and replay attempts to leave all state unchanged. */
async function inert(options: Options)
{
  const before = await nats.store.head();
  const wake = vi.fn(forbidden);
  const composeCheck = expect(await sendPrepared(wake, options));
  composeCheck.toEqual({ status: unconfirmedSend });
  const wakeCheck = expect(wake);
  wakeCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), before);
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
  const framesCheck = expect(preparedComputer.frames);
  framesCheck.toEqual([]);
}
it.each([{}, { enabled: false }, { enabled: true, replay: true }])(
  'keeps default-disabled and replay inert: %j', inert);

const stages = [SharedEvent.ConversationCreated, SharedEvent.MessagePosted, allowanceSet,
  activationAdmitted, SharedEvent.ComputerStarted];

/** Hold the access clock steady for exactly one send attempt. */
async function sendWithHeldFixtureClock()
{
  // Keep fixture scheduling delays from spending the access period before the fault.
  const clockSpy = holdFixtureClock();
  try {
    return await sendPrepared(preparedComputer.wake);
  } finally {
    clockSpy.mockRestore();
  }
}

/** Interrupt one delivery stage and inspect what survives a restart. */
async function savedStageFault(stage: string, after: boolean)
{
  const append = nats.store.append.bind(nats.store);
  let injected = false;
  async function failStage(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    const fail = !injected && proposed.type === stage;
    if (fail) {
      injected = true;
    }
    if (fail && !after) {
      forbidden();
    }
    const result = await append(...supplied);
    if (fail) {
      forbidden();
    }
    return result;
  }
  const fault = vi.spyOn(nats.store, 'append');
  fault.mockImplementation(failStage);
  await sendWithHeldFixtureClock();
  function reachedFault()
  {
    return injected;
  }
  await until(reachedFault);
  await preparedComputer.link.settled();
  fault.mockRestore();
  await nats.stop();
  await nats.restart();
  await startBudget();
  const before = await nats.store.head();
  const beforeAllocation = stage === SharedEvent.ConversationCreated || stage === SharedEvent.MessagePosted
    || (stage === allowanceSet && !after);
  if (beforeAllocation) {
    const executedThreadsCheck = expect(preparedComputer.executedThreads);
    executedThreadsCheck.toEqual([]);
    const savedCheck = expect(await saved(activationAdmitted, RoutineExample.RoutineStream));
    savedCheck.toEqual([]);
    const retryResult = expect(await sendWithHeldFixtureClock());
    retryResult.toEqual({ status: sentTurn });
    await until(preparedComputer.executed);
    const recoveredThreads = expect(preparedComputer.executedThreads);
    recoveredThreads.toEqual([nextThread]);
    assert.equal(preparedComputer.nativeStarts, 2);
    await assertCounts(nextThread);
    const recoveredPosition = await nats.store.head();
    const repeatedSend = expect(await sendWithHeldFixtureClock());
    repeatedSend.toEqual({ status: unconfirmedSend });
    assert.equal(await nats.store.head(), recoveredPosition);
    const replayedThreads = expect(preparedComputer.executedThreads);
    replayedThreads.toEqual([nextThread]);
    assert.equal(preparedComputer.nativeStarts, 2);
  } else {
    const retryResult = expect(await sendWithHeldFixtureClock());
    retryResult.toEqual({ status: unconfirmedSend });
    assert.equal(await nats.store.head(), before);
    const executedThreadsCheck = expect(preparedComputer.executedThreads);
    executedThreadsCheck.toEqual([]);
  }
  assert.ok(actor.state.roots.length <= 1);
  const reservationsCheck = expect(actor.state.reservations);
  reservationsCheck.toEqual([]);
  for (const type of stages) {
    let subject = `conversation-${conversationId}`;
    if (type === allowanceSet) {
      subject = budgetStream;
    }
    if (type === activationAdmitted) {
      subject = RoutineExample.RoutineStream;
    }
    if (type === SharedEvent.ComputerStarted) {
      subject = computerStream;
    }
    assert.ok((await saved(type, subject)).length <= 1);
  }
}
for (const stage of stages) {
  const checkStageFault = savedStageFault.bind(undefined, stage);
  it.each([false, true])(`recovers only before allocation after ${stage} fault, saved=%s`,
    checkStageFault);
}

/** Invalidate the selected part of the assistant’s access. */
async function change(kind: string)
{
  if (kind === workerLost) {
    releaseOwnership();
  } else if (kind === pauseRequest) {
    await nats.seed([routine(RoutineRecord.Paused)]);
  } else {
    const removal = { memberId: ActorId.Alice, removedBy: AccessRole.Admin };
    const removed = record('removed', RoutineExample.MemberStream, memberRemoved, removal);
    await nats.seed([removed]);
  }
}

/** Lose access before or after starting the Computer and verify no work executes. */
async function refusesChangedAccess(kind: string, late: boolean)
{
  if (late)
    holdFixtureClock();
  const append = nats.store.append.bind(nats.store);
  let injected = false;
  async function afterStart(...supplied: Parameters<typeof append>)
  {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === SharedEvent.ComputerStarted && !injected) {
      injected = true;
      await change(kind);
    }
    return result;
  }

  /** Return the bridge connected to the requested assistant. */
  async function wake(assistantId: string)
  {
    if (!late) {
      advanceWake();
      await change(kind);
    }
    return preparedComputer.wake(assistantId);
  }
  if (late) {
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementation(afterStart);
  }
  await sendPrepared(wake);
  if (late) {
    function refused()
    {
      return preparedComputer.closedSessions > 0;
    }
    await until(refused);
    assert.equal(injected, true);
  }
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  function executable(frame: z.infer<typeof savedEventFields>)
  {
    return frame['type'] === SessionFrame.Ack && typeof frame['token'] === 'string';
  }
  const filterCheck = expect(preparedComputer.frames.filter(executable));
  filterCheck.toEqual([]);
  assert.equal(preparedComputer.link.socket.readyState, preparedComputer.link.socket.OPEN);
}
for (const kind of [memberResource, pauseRequest, workerLost]) {
  const checkChangedAccess = refusesChangedAccess.bind(undefined, kind);
  it.each([false, true])(`refuses ${kind} loss during wake or after saved start, late=%s`,
    checkChangedAccess);
}

/** Do not send again when the Computer acknowledgement is lost. */
async function lostSendReply()
{
  const socket = preparedComputer.link.socket;
  const send = preparedComputer.send;
  function loseReply(bytes: Parameters<typeof send>[0])
  {
    send(bytes);
    if (typeof bytes === 'string' && savedEventFields.parse(JSON.parse(bytes))['type'] === SessionFrame.Turn) {
      forbidden();
    }
  }
  observeFrames(socket, loseReply);
  const retryResult = expect(await sendWithHeldFixtureClock());
  retryResult.toEqual({ status: unconfirmedSend });
  function refused()
  {
    return preparedComputer.closedSessions === 1;
  }
  await until(refused);
  await preparedComputer.link.settled();
  const composeCheck = expect(await sendPrepared(preparedComputer.wake));
  composeCheck.toEqual({ status: unconfirmedSend });
  await assertCounts();
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
}
it('never repeats a send whose transport reply was lost', lostSendReply);

/** Refuse a missing, failed or mismatched Computer preparation. */
async function refusesPreparation(kind: string)
{
  const link = preparedComputer.link;
  if (kind === missingLink) {
    const prepareSpy = vi.spyOn(link, 'prepareRoutineThread');
    const error = new Error('private-native-canary');
    prepareSpy.mockRejectedValue(error);
  } else if (kind === wrongThreadId) {
    const prepare = link.prepareRoutineThread;
    async function wrongThread(...supplied: Parameters<typeof prepare>)
    {
      await prepare(...supplied);
      return 'not-the-native-thread';
    }
    const prepareSpy = vi.spyOn(link, 'prepareRoutineThread');
    prepareSpy.mockImplementation(wrongThread);
  }

  /** Return the bridge connected to the requested assistant. */
  async function wake(assistantId: string)
  {
    const ready = await preparedComputer.wake(assistantId);
    if (kind === computerIdentity) {
      return { ...ready, link: { ...link, computerId: 'wrong-computer' } };
    }
    return ready;
  }
  await sendPrepared(wake);
  if (kind === wrongThreadId) {
    function refused()
    {
      return preparedComputer.closedSessions > 0;
    }
    await until(refused);
  }
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  assert.equal(link.socket.readyState, link.socket.OPEN);
}
it.each([missingLink, computerIdentity, wrongThreadId])('refuses %s preparation without closing the bridge',
  refusesPreparation);

/** Allow another thread to start without invalidating this one. */
async function anotherThread()
{
  holdFixtureClock();
  const append = nats.store.append.bind(nats.store);
  let injected = false;
  async function startOther(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === SharedEvent.ComputerStarted && !injected) {
      injected = true;
      const other = { assistantId: RoutineExample.AssistantId, computerId: computerIdentity,
        conversationId: RoutineExample.Other, turnId: 'other-turn', threadId: 'other-thread',
        requesterId: ActorId.Alice, task: 'chat_turn', executionMode: Execution.Restricted };
      await nats.seed([record('other-start', computerStream,
        SharedEvent.ComputerStarted, other)]);
    }
    return append(...supplied);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(startOther);
  const composeCheck = expect(await sendPrepared(preparedComputer.wake));
  composeCheck.toEqual({ status: sentTurn });
  await until(preparedComputer.executed);
  assert.equal(injected, true);
  await assertCounts();
}
it('allows another thread to start during the checked computer append', anotherThread);

/** Require current worker ownership before waking the Computer. */
async function refusesBeforeWake()
{
  releaseOwnership();
  const options = { enabled: true };
  await inert(options);
}
it('checks worker ownership before allowing wake', refusesBeforeWake);
