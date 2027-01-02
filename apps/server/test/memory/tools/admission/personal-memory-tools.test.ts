/** @file Check which Memory tools a personal assistant may offer before and after discovery. */

import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import * as crypto from 'node:crypto';
import * as processes from 'node:child_process';

import type { EventPayload } from '@opencrane/events-definitions/types';
import type { TurnSummary } from '@opencrane/auth-computers/models/computer-summary';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { openfga } from '@opencrane/authz-fixture';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { losslessJson } from '@opencrane/events-json';
import { privateCallers } from '@opencrane/computers-private-callers';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { envelope } from '@opencrane/event-store/model-event';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { catalogueEvidence, toolEvidence } from '@opencrane/models-runtime-fixture/catalogue';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { checkPrivateTurnTools } from '@opencrane/tools-offers/turn-tools';
import type { TurnToolServerState } from '@opencrane/tools-offers/types';
import {
  correctTool, forgetTool, memoryRecallTool as recallTool, rememberTool,
} from '@opencrane/events-memory-catalogue';

import {
  memoryJourney,
} from '../../../../../../scripts/private-memory-qualification/memory-journey.ts';
import {
  privateToolOffer,
} from '../../../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';
import {
  initialQualificationFixture,
} from '../../../support/memory/delivery/initial-qualification.ts';
import {
  preparePersonalMemoryTools, preparePersonalRecallLoad,
} from '../../../../src/chat/personal-memory-tools.ts';
import {
  AccessRole, ActorId, SharedEvent, WorkStatus, Execution, MessageField, GrantResource,
  AssistantKind,
} from '../../../conversations/examples.ts';
import { NativeTool } from '../native-examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { OfferExample } from './examples.ts';

/** Record attempts to open private content while checking an offer. */
async function cryptoModule()
{
  const actual = await vi.importActual<typeof import('node:crypto')>('node:crypto');
  return { ...actual, createDecipheriv: vi.fn(actual.createDecipheriv) };
}

/** Keep real process methods available while checking for unintended launches. */
async function processModule()
{
  const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  return { ...actual };
}

/** Inspect any file access during a permission check. */
async function filesystemModule()
{
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
  return { ...actual };
}
vi.mock('node:fs', filesystemModule);
vi.mock('node:crypto', cryptoModule);
vi.mock('node:child_process', processModule);

let fga: Awaited<ReturnType<typeof openfga>>;

/** Start a disposable permission service for this suite. */
async function startServices()
{
  fga = await openfga();
}

/** Release the permission service after the final turn. */
async function stopServices()
{
  await fga?.close();
}
beforeAll(startServices, 120_000);
afterAll(stopServices);
afterEach(vi.restoreAllMocks);

const unavailableContext = /memory_context_unavailable/;
const operations = [NativeTool.Recall, NativeTool.Remember, NativeTool.Correct, NativeTool.Forget] as const;
const definitions = { recall: recallTool, remember: rememberTool,
  correct: correctTool, forget: forgetTool };
const grantSubject = grantStream(GrantResource.ToolServer, DeliveryExample.Server);

/** Fail if tool preparation tries to read a projection. */
function rejectSql(): never
{
  throw new Error('Unexpected SQL');
}
const noSql = { query: rejectSql };

/** Accept registration closure without contacting a Computer. */
function dropped()
{
  // No proxy runs in this preparation fixture.
}

type Operation = typeof operations[number] | typeof OfferExample.Combined;

/** Register a private turn with a saved catalogue and configurable permissions. */
async function fixture(operation: Operation = NativeTool.Recall, role: string = AccessRole.Owner,
  deploymentReads = false)
{
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding);
  async function save(subject: string, type: string, data: EventPayload, apply = true)
  {
    const event = envelope('test', subject, type, data);
    if (type === OfferExample.Reviewed)
      event.principal = { kind: MessageField.Human, id: ActorId.Alice };
    await nats.seed([event]);
    if (apply)
      await auth.handler.handle(event, noSql);
    return event;
  }
  await save('member-alice', SharedEvent.MemberJoined, {
    memberId: ActorId.Alice, email: 'alice@example.test', displayName: 'Alice', role,
  });
  await save('assistant-assistant', SharedEvent.AssistantCreated, {
    assistantId: NativeTool.Assistant, ownerId: ActorId.Alice, kind: AssistantKind.Personal,
  });
  for (const [granteeKind, granteeId] of [[AccessRole.Member, ActorId.Alice], [NativeTool.Assistant,
    NativeTool.Assistant]]) {
    await save(grantSubject, SharedEvent.GrantGiven, {
      resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server, granteeKind, granteeId,
      grantedBy: ActorId.Alice,
    });
  }
  const callers = privateCallers(dropped);
  onTestFinished(callers.close);
  const grant = { silo: 'test', requesterId: ActorId.Alice, assistantId: NativeTool.Assistant,
    computerId: 'computer', conversation: 'conversation', turnId: ContextExample.TurnId,
      thread: DeliveryExample.Thread,
    generation: 1, inputGeneration: 1, expires: Date.now() + 60_000 };
  const registration = callers.register(grant);
  registration.bind(grant.thread);
  const data = { conversationId: 'conversation', turnId: ContextExample.TurnId,
    threadId: DeliveryExample.Thread,
    requesterId: ActorId.Alice, assistantId: NativeTool.Assistant, computerId: 'computer',
    task: 'chat_turn', executionMode: Execution.Restricted };
  const event = envelope('test', 'computer-assistant', SharedEvent.ComputerStarted, data);
  event.source = 'opencrane-server';
  await nats.seed([event]);
  const sequence = await nats.store.head('computer-assistant');
  const turn: TurnSummary = { hasStart: true, firstStart: { event, sequence },
    firstClose: undefined };
  const selected = operation === OfferExample.Combined ? operations : [operation];
  const state: TurnToolServerState = {
    serverId: DeliveryExample.Server, connectionId: 'server', published: true,
      accountMode: NativeTool.NoAccount,
    serverInfo: { name: 'OpenCrane memory', version: '1' },
    discoveryTools: [], policyTools: [],
  };
  for (const name of selected) {
    const definition = JSON.stringify(definitions[name]);
    const revision = losslessJson(definition).digest;
    state.discoveryTools.push({ name, definition, revision });
    state.policyTools.push({ name, revision, reviewed: true, costCents: 0, mode: NativeTool.Allow });
  }
  function readServer()
  {
    return Promise.resolve(state);
  }
  const runtime = { sourceSha: 'a'.repeat(40), imageDigest: `sha256:${'b'.repeat(64)}`,
    environmentId: 'disposable-test-host' };
  const qualification = { ...runtime, result: 'PASS', checks: {
    privateTurns: 'PASS', nativeRecall: 'PASS', requesterIsolation: 'PASS',
    sessionIsolation: 'PASS', invalidation: 'PASS', unrelatedActivity: 'PASS',
    stopReconnect: 'PASS', replacementReload: 'PASS', persistence: 'PASS',
  } };
  const input = { silo: 'test', store: nats.store, binding, operation,
    requesterId: ActorId.Alice, assistantId: NativeTool.Assistant,
    scopeId: memoryScopeId('test', NativeTool.Person, ActorId.Alice), baseMessageBytes: 100,
    turn, grant, caller: registration.caller, callers, runtime, qualification,
    readServer: vi.fn(readServer) };
  const realCheck = auth.check.bind(auth);
  const realUse = auth.use.bind(auth);
  const check = vi.spyOn(auth, 'check');
  const use = vi.spyOn(auth, 'use');
  const append = vi.spyOn(nats.store, 'append');
  const decryptions = vi.mocked(crypto.createDecipheriv);
  decryptions.mockClear();
  const spawned = vi.spyOn(processes, 'spawn');
  spawned.mockClear();
  function noEffects()
  {
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    const createDecipherivCheck = expect(crypto.createDecipheriv);
    createDecipherivCheck.not.toHaveBeenCalled();
    if (!deploymentReads)
      assert.equal(spawned.mock.calls.length, 0);
  }
  onTestFinished(noEffects);
  return { input, auth, check, use, realCheck, realUse, save, registration, state, append };
}

/** Offer only the named tool to the permitted requester. */
async function preparesOwner(operation: typeof operations[number])
{
  const { input, check, use } = await fixture(operation);
  const tools = await preparePersonalMemoryTools(input);
  assert.equal(tools.length, 1);
  const definitionsCheck = expect(tools[0]?.definitions);
  definitionsCheck.toEqual([JSON.stringify(definitions[operation])]);
  assert.equal(checkPrivateTurnTools(tools, input), true);
  assert.equal(checkPrivateTurnTools([...tools], input), false);
  const membership = expect(check);
  membership.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, AccessRole.Member);
  const callsCheck = expect(use.mock.calls);
  callsCheck.toEqual([
    [NativeTool.Person, ActorId.Alice, GrantResource.ToolServer, DeliveryExample.Server],
    [NativeTool.Assistant, NativeTool.Assistant, GrantResource.ToolServer, DeliveryExample.Server],
  ]);
}
it.each(operations)('prepares the owner’s original approved %s list without effects', preparesOwner);

/** Withdraw membership while another access check is pending. */
async function removal(setup: Awaited<ReturnType<typeof fixture>>)
{
  await setup.save('member-alice', 'member.removed',
    { memberId: ActorId.Alice, removedBy: ActorId.Owner }, false);
}

/** Check a saved removal before a subsequent service error. */
async function refusesBeforeFailure(service: typeof NativeTool.Catalogue | typeof OfferExample.Authorisation,
  operation: Operation = NativeTool.Recall)
{
  const setup = await fixture(operation);
  await removal(setup);
  assert.equal((await setup.auth.check(ActorId.Alice, AccessRole.Member)).allowed, true);
  setup.check.mockClear();
  const failure = new Error('private-upstream-canary');
  if (service === NativeTool.Catalogue)
    setup.input.readServer.mockRejectedValue(failure);
  if (service === OfferExample.Authorisation)
    setup.check.mockRejectedValue(failure);
  await assert.rejects(preparePersonalMemoryTools(setup.input), MemberAccessRefused);
  const readServerCheck = expect(setup.input.readServer);
  readServerCheck.not.toHaveBeenCalled();
  const membershipCheck = expect(setup.check);
  membershipCheck.not.toHaveBeenCalled();
  const useCheck = expect(setup.use);
  useCheck.not.toHaveBeenCalled();
}

/** Keep a membership refusal even when preparing just one tool. */
async function singleFailureBefore(service: typeof NativeTool.Catalogue | typeof OfferExample.Authorisation)
{
  await refusesBeforeFailure(service);
}
it.each([NativeTool.Catalogue, OfferExample.Authorisation] as const)(
  'preserves saved removal before the unavailable %s is called', singleFailureBefore);

/** Refuse stale permission data when the latest change has not been applied. */
async function refusesMissingReceipt(subject: typeof OfferExample.Membership | typeof DeliveryExample.Grant)
{
  const setup = await fixture();
  let event: Awaited<ReturnType<typeof setup.save>>;
  if (subject === OfferExample.Membership) {
    event = await setup.save('member-alice', SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Owner, newRole: AccessRole.Member,
        changedBy: ActorId.Owner,
    }, false);
  } else {
    event = await setup.save(grantSubject, 'grant.revoked', {
      resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server, granteeId: ActorId.Alice,
      granteeKind: AccessRole.Member, revokedBy: ActorId.Owner,
    }, false);
  }
  assert.equal((await setup.auth.use(NativeTool.Person, ActorId.Alice, GrantResource.ToolServer,
    DeliveryExample.Server)).allowed, true);
  setup.use.mockClear();
  const offeredTools = expect(await preparePersonalMemoryTools(setup.input));
  offeredTools.toEqual([]);
  await setup.auth.handler.handle(event, noSql);
  const tools = await preparePersonalMemoryTools(setup.input);
  assert.equal(tools.length, subject === OfferExample.Membership ? 1 : 0);
}
it.each([OfferExample.Membership, DeliveryExample.Grant] as const)('refuses an unapplied %s receipt',
  refusesMissingReceipt);

/** Withhold the offer if the permission service is unavailable. */
async function refusesOutage()
{
  const { input } = await fixture();
  input.binding = { ...input.binding, apiUrl: 'http://127.0.0.1:1' };
  const offeredTools = expect(await preparePersonalMemoryTools(input));
  offeredTools.toEqual([]);
}
it('offers no tools when only IAM is unavailable', refusesOutage);

/** Reject an access check that finishes after its deadline. */
async function refusesLateReceipt()
{
  const { input, auth, check, use } = await fixture();
  const applied = auth.applied.bind(auth);
  const now = performance.now();
  const clock = vi.spyOn(performance, 'now');
  // Freeze the start too so service scheduling cannot move the expected expiry.
  clock.mockReturnValue(now);
  async function late(eventId: string)
  {
    const result = await applied(eventId);
    clock.mockReturnValue(now + 10_001);
    return result;
  }
  const appliedSpy = vi.spyOn(auth, 'applied');
  appliedSpy.mockImplementationOnce(late);
  const offeredTools = expect(await preparePersonalMemoryTools(input));
  offeredTools.toEqual([]);
  assert.ok(check.mock.calls.length <= 1);
  assert.ok(use.mock.calls.length <= 2);
  clock.mockRestore();
}
it('does not renew the read deadline for a late applied receipt', refusesLateReceipt);

/** Require the assistant grant even after an administrator changes role. */
async function adminScope()
{
  const setup = await fixture(NativeTool.Correct, AccessRole.Admin);
  setup.input.scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Bob);
  const offeredTools = expect(await preparePersonalMemoryTools(setup.input));
  offeredTools.toEqual([]);
  setup.input.scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Alice);
  await setup.save('member-alice', SharedEvent.MemberRoleChanged, {
    memberId: ActorId.Alice, previousRole: AccessRole.Admin, newRole: AccessRole.Member,
      changedBy: ActorId.Owner,
  });
  assert.equal((await preparePersonalMemoryTools(setup.input)).length, 1);
  await setup.save(grantSubject, 'grant.revoked', {
    resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
      granteeKind: NativeTool.Assistant,
    granteeId: NativeTool.Assistant, revokedBy: ActorId.Owner,
  });
  const repeatedOffer = expect(await preparePersonalMemoryTools(setup.input));
  repeatedOffer.toEqual([]);
}
it('limits admins to their own scope and keeps only granted rights after demotion', adminScope);

const changes = [DeliveryExample.Removal, OfferExample.Demotion, DeliveryExample.Grant,
  OfferExample.Activity, DeliveryExample.Caller, NativeTool.Generation, NativeTool.Qualification,
  DeliveryExample.Deadline] as const;

/** Alter permissions or the caller while the catalogue is being read. */
async function changesDuringRead(change: typeof changes[number],
  stage: typeof NativeTool.Catalogue | typeof OfferExample.Authorisation,
  operation: Operation = NativeTool.Recall)
{
  const setup = await fixture(operation);
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  async function readServer()
  {
    started.resolve();
    await resume.promise;
    return setup.state;
  }
  const use = setup.realUse;
  async function delayedUse(...args: Parameters<typeof use>)
  {
    const permission = await use(...args);
    started.resolve();
    await resume.promise;
    return permission;
  }
  if (stage === NativeTool.Catalogue)
    setup.input.readServer.mockImplementation(readServer);
  if (stage === OfferExample.Authorisation)
    setup.use.mockImplementationOnce(delayedUse);
  const preparing = preparePersonalMemoryTools(setup.input);
  const result = Promise.allSettled([preparing]);
  await started.promise;
  if (change === DeliveryExample.Removal)
    await removal(setup);
  if (change === OfferExample.Demotion) {
    await setup.save('member-alice', SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Owner, newRole: AccessRole.Member,
        changedBy: ActorId.Owner,
    });
  }
  if (change === DeliveryExample.Grant) {
    await setup.save(grantSubject, 'grant.revoked', {
      resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
        granteeKind: NativeTool.Assistant,
      granteeId: NativeTool.Assistant, revokedBy: ActorId.Owner,
    }, false);
  }
  if (change === OfferExample.Activity) {
    await setup.save(OfferExample.Conversation, SharedEvent.TurnStarted, {
      conversationId: 'conversation', assistantId: NativeTool.Assistant, turnId: 'another',
    }, false);
    await setup.save(OfferExample.Conversation, 'file.uploaded', {
      conversationId: 'conversation', fileId: 'file', uploadedBy: ActorId.Alice, name: 'safe.txt',
      size: 1, sha256: 'a'.repeat(64), mime: 'text/plain', objectKey: 'test/conversation/file',
    }, false);
  }
  if (change === DeliveryExample.Caller)
    setup.registration.close();
  if (change === NativeTool.Generation)
    setup.input.grant.inputGeneration += 1;
  if (change === NativeTool.Qualification)
    setup.input.qualification = {
    ...setup.input.qualification, result: 'FAIL',
  };
  if (change === DeliveryExample.Deadline) {
    const late = performance.now() + 10_001;
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(late);
  }
  resume.resolve();
  const [outcome] = await result;
  if (change === DeliveryExample.Removal) {
    assert.equal(outcome?.status, OfferExample.Rejected);
    if (outcome?.status === OfferExample.Rejected)
      assert.ok(outcome.reason instanceof MemberAccessRefused);
  } else {
    assert.equal(outcome?.status, OfferExample.Fulfilled);
    if (outcome?.status === OfferExample.Fulfilled) {
      assert.equal(outcome.value.length, change === OfferExample.Activity ? 1 : 0);
      if (change === OfferExample.Activity) {
        assert.equal(checkPrivateTurnTools(outcome.value, setup.input), true);
        if (operation === OfferExample.Combined)
          assert.deepEqual(outcome.value, privateToolOffer(OfferExample.Combined));
      }
    }
  }
  assert.equal(setup.check.mock.calls.length, 1);
  assert.equal(setup.use.mock.calls.length, 2);
}
for (const stage of [NativeTool.Catalogue, OfferExample.Authorisation] as const) {
  async function checksChange(change: typeof changes[number])
  {
    await changesDuringRead(change, stage);
  }
  it.each(changes)(`confirms %s after a delayed ${stage} read`, checksChange);
}

/** Record membership loss while an access check fails. */
async function removalDuringFailure(service: typeof NativeTool.Catalogue | typeof OfferExample.Authorisation,
  operation: Operation = NativeTool.Recall)
{
  const setup = await fixture(operation);
  async function failsAfterRemoval(): Promise<never>
  {
    await removal(setup);
    throw new Error('private-upstream-canary');
  }
  if (service === NativeTool.Catalogue)
    setup.input.readServer.mockImplementation(failsAfterRemoval);
  if (service === OfferExample.Authorisation)
    setup.use.mockImplementationOnce(failsAfterRemoval);
  await assert.rejects(preparePersonalMemoryTools(setup.input), MemberAccessRefused);
  assert.equal(setup.check.mock.calls.length, 1);
  assert.ok(setup.use.mock.calls.length <= 2);
}

/** Preserve the membership refusal when one tool cannot be checked. */
async function singleFailureDuring(service: typeof NativeTool.Catalogue | typeof OfferExample.Authorisation)
{
  await removalDuringFailure(service);
}
it.each([NativeTool.Catalogue, OfferExample.Authorisation] as const)(
  'preserves removal saved during a failing %s read without another decision', singleFailureDuring);

/** Keep an earlier refusal if the final history read is unavailable. */
async function preservesConfirmedRefusal()
{
  const setup = await fixture();
  const check = setup.realCheck;
  const failure = new Error('private-upstream-canary');
  function unavailableHistory(): never
  {
    throw failure;
  }
  async function deny(...args: Parameters<typeof check>)
  {
    await setup.save('member-alice', 'member.removed', {
      memberId: ActorId.Alice, removedBy: ActorId.Owner,
    });
    const permission = await check(...args);
    const readStreamSpy = vi.spyOn(setup.input.store, 'readStream');
    readStreamSpy.mockImplementation(unavailableHistory);
    return permission;
  }
  setup.check.mockImplementationOnce(deny);
  await assert.rejects(preparePersonalMemoryTools(setup.input), MemberAccessRefused);
  assert.equal(setup.check.mock.calls.length, 1);
  const readServerCheck = expect(setup.input.readServer);
  readServerCheck.not.toHaveBeenCalled();
}
it('keeps a confirmed membership refusal when further history reads would fail',
  preservesConfirmedRefusal);

/** Require an applied grant for a team assistant. */
async function checksTeamReceipts()
{
  const setup = await fixture();
  await setup.save('team-group', 'team.created', {
    teamId: NativeTool.Group, name: 'Group', createdBy: ActorId.Alice,
  });
  await setup.save('team-group', 'team.member_added', {
    teamId: NativeTool.Group, memberId: ActorId.Alice, addedBy: ActorId.Alice,
  });
  await setup.save(grantSubject, SharedEvent.GrantGiven, {
    resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
      granteeKind: AssistantKind.Team,
    granteeId: NativeTool.Group, grantedBy: ActorId.Alice,
  });
  await setup.save(grantSubject, 'grant.revoked', {
    resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
      granteeKind: AccessRole.Member,
    granteeId: ActorId.Alice, revokedBy: ActorId.Alice,
  });
  assert.equal((await preparePersonalMemoryTools(setup.input)).length, 1);
  await setup.save('team-group', 'team.member_removed', {
    teamId: NativeTool.Group, memberId: ActorId.Alice, removedBy: ActorId.Alice,
  }, false);
  const offeredTools = expect(await preparePersonalMemoryTools(setup.input));
  offeredTools.toEqual([]);
}
it('requires applied team membership when a team supplies the personal tool grant',
  checksTeamReceipts);

/** Pause the final access read while the turn identity changes. */
async function changesDuringConfirmation(change: typeof DeliveryExample.Caller | typeof NativeTool.Generation | typeof NativeTool.Qualification | typeof ContextExample.TurnId)
{
  const setup = await fixture();
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const readHead = setup.input.store.head.bind(setup.input.store);
  let catalogueRead = false;
  function readServer()
  {
    catalogueRead = true;
    return Promise.resolve(setup.state);
  }
  async function delayedHead(...args: Parameters<typeof readHead>)
  {
    const position = await readHead(...args);
    if (catalogueRead) {
      catalogueRead = false;
      started.resolve();
      await resume.promise;
    }
    return position;
  }
  setup.input.readServer.mockImplementation(readServer);
  const headSpy = vi.spyOn(setup.input.store, 'head');
  headSpy.mockImplementation(delayedHead);
  const preparing = preparePersonalMemoryTools(setup.input);
  await started.promise;
  if (change === DeliveryExample.Caller)
    setup.registration.close();
  if (change === NativeTool.Generation)
    setup.input.grant.inputGeneration += 1;
  if (change === NativeTool.Qualification)
    setup.input.qualification.checks.persistence = 'FAIL';
  if (change === ContextExample.TurnId) {
    setup.input.turn.firstClose = { sequence: 100, status: WorkStatus.Completed };
  }
  resume.resolve();
  const preparingCheck = expect(await preparing);
  preparingCheck.toEqual([]);
  assert.equal(setup.check.mock.calls.length, 1);
  assert.equal(setup.use.mock.calls.length, 2);
}
it.each([DeliveryExample.Caller, NativeTool.Generation, NativeTool.Qualification,
  ContextExample.TurnId] as const)(
  'rejects changed %s during final access confirmation', changesDuringConfirmation);

/** Check the catalogue once before offering the full set of permitted tools. */
async function preparesCombined()
{
  const { input, check, use } = await fixture(OfferExample.Combined);
  const tools = await preparePersonalMemoryTools(input);
  const toolsCheck = expect(tools);
  toolsCheck.toEqual(privateToolOffer(OfferExample.Combined));
  assert.equal(checkPrivateTurnTools(tools, input), true);
  assert.equal(checkPrivateTurnTools([...tools], input), false);
  const membership = expect(check);
  membership.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, AccessRole.Member);
  const callsCheck = expect(use.mock.calls);
  callsCheck.toEqual([
    [NativeTool.Person, ActorId.Alice, GrantResource.ToolServer, DeliveryExample.Server],
    [NativeTool.Assistant, NativeTool.Assistant, GrantResource.ToolServer, DeliveryExample.Server],
  ]);
  const catalogue = expect(input.readServer);
  catalogue.toHaveBeenCalledExactlyOnceWith(DeliveryExample.Server);
}
it('prepares all four approved tools with one membership decision', preparesCombined);

async function refusesCombinedRemoval()
{
  const setup = await fixture(OfferExample.Combined);
  await removal(setup);
  assert.equal((await setup.realCheck(ActorId.Alice, AccessRole.Member)).allowed, true);
  assert.equal((await setup.realUse(NativeTool.Person, ActorId.Alice, GrantResource.ToolServer,
    DeliveryExample.Server)).allowed, true);
  assert.equal((await setup.realUse(NativeTool.Assistant, NativeTool.Assistant,
    GrantResource.ToolServer, DeliveryExample.Server)).allowed, true);
  assert.equal(setup.input.callers.check(setup.input.grant), true);
  await assert.rejects(preparePersonalMemoryTools(setup.input), MemberAccessRefused);
  const membershipCheck = expect(setup.check);
  membershipCheck.not.toHaveBeenCalled();
  const useCheck = expect(setup.use);
  useCheck.not.toHaveBeenCalled();
  const readServerCheck = expect(setup.input.readServer);
  readServerCheck.not.toHaveBeenCalled();
}
it('refuses combined preparation after removal despite a live turn and stale grants',
  refusesCombinedRemoval);

/** Refuse all tools if the server cannot confirm membership. */
async function combinedFailureBefore(service: typeof NativeTool.Catalogue | typeof OfferExample.Authorisation)
{
  await refusesBeforeFailure(service, OfferExample.Combined);
}

/** Refuse all tools if the member is removed during a failed read. */
async function combinedFailureDuring(service: typeof NativeTool.Catalogue | typeof OfferExample.Authorisation)
{
  await removalDuringFailure(service, OfferExample.Combined);
}
it.each([NativeTool.Catalogue, OfferExample.Authorisation] as const)(
  'preserves combined removal before %s failure', combinedFailureBefore);
it.each([NativeTool.Catalogue, OfferExample.Authorisation] as const)(
  'preserves combined removal during %s failure', combinedFailureDuring);

for (const stage of [NativeTool.Catalogue, OfferExample.Authorisation] as const) {
  async function combinedChange(change: typeof changes[number])
  {
    await changesDuringRead(change, stage, OfferExample.Combined);
  }
  it.each(changes)(`confirms combined %s after a delayed ${stage} read`, combinedChange);
}

/** Check both sides of the grant before releasing a combined offer. */
async function refusesCombinedPermission(kind: typeof NativeTool.Person | typeof NativeTool.Assistant)
{
  const setup = await fixture(OfferExample.Combined);
  const granteeKind = kind === NativeTool.Person ? AccessRole.Member : NativeTool.Assistant;
  const granteeId = kind === NativeTool.Person ? ActorId.Alice : NativeTool.Assistant;
  await setup.save(grantSubject, 'grant.revoked', {
    resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server, granteeKind, granteeId,
    revokedBy: ActorId.Owner,
  });
  assert.equal((await setup.realUse(kind, granteeId, GrantResource.ToolServer,
    DeliveryExample.Server)).allowed, false);
  const offeredTools = expect(await preparePersonalMemoryTools(setup.input));
  offeredTools.toEqual([]);
  const membership = expect(setup.check);
  membership.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, AccessRole.Member);
  assert.equal(setup.use.mock.calls.length, kind === NativeTool.Person ? 1 : 2);
  const readServerCheck = expect(setup.input.readServer);
  readServerCheck.not.toHaveBeenCalled();
}
it.each([NativeTool.Person, NativeTool.Assistant] as const)(
  'refuses all four tools when the %s permission callback denies access', refusesCombinedPermission);

/** Pin the exact tool advertised when earlier facts are loaded. */
function rememberOffer()
{
  const tools = privateToolOffer(NativeTool.Recall);
  tools[0]!.definitions.push(...privateToolOffer(NativeTool.Remember)[0]!.definitions);
  tools[0]!.modes[NativeTool.Remember] = NativeTool.Allow;
  tools[0]!.definitions.push(...privateToolOffer(NativeTool.Correct)[0]!.definitions);
  tools[0]!.modes[NativeTool.Correct] = NativeTool.Allow;
  tools[0]!.definitions.push(...privateToolOffer(NativeTool.Forget)[0]!.definitions);
  tools[0]!.modes[NativeTool.Forget] = NativeTool.Allow;
  return tools;
}

/** Prepare a reviewed server, private turn and discovery request. */
async function recallLoadFixture()
{
  const setup = await fixture(NativeTool.Recall, ActorId.Owner, true);
  const readyComputer = {
    assistantId: NativeTool.Assistant, computerId: 'computer', generation: 1, podUid: 'fixture',
  };
  await setup.save('computer-assistant', SharedEvent.ComputerReady, readyComputer, false);
  const createdConversation = {
    conversationId: 'conversation', mode: OfferExample.PersonalTurn, assistantId: NativeTool.Assistant,
    createdBy: ActorId.Alice,
  };
  await setup.save(OfferExample.Conversation, SharedEvent.ConversationCreated, createdConversation, false);
  function evidence(definition: typeof recallTool | typeof rememberTool | typeof correctTool
    | typeof forgetTool)
  {
    const encoded = JSON.stringify(definition);
    const declared = { name: definition.name, reviewed: true, costCents: 0 };
    return { ...toolEvidence(declared), definition: encoded, revision: losslessJson(encoded).digest };
  }
  const tools = [evidence(recallTool), evidence(rememberTool), evidence(correctTool),
    evidence(forgetTool)];
  const catalogue = catalogueEvidence(tools);
  const registeredServer = { serverId: DeliveryExample.Server,
    kind: OfferExample.Hosted, registeredBy: ActorId.Alice,
      locator: `registry.example.test/memory@sha256:${'a'.repeat(64)}` };
  await setup.save(DeliveryExample.Catalogue, 'mcp.server_registered', registeredServer, false);
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + 300_000).toISOString();
  const discoveredServer = { serverId: DeliveryExample.Server,
    connectionId: 'server', accountMode: NativeTool.NoAccount, checkedAt, expiresAt,
    serverInfo: { name: 'OpenCrane memory', version: '1' }, ...catalogue };
  await setup.save(DeliveryExample.Catalogue, 'mcp.server_discovered', discoveredServer, false);
  const policy = await readToolPolicy(setup.input.store, 'test', DeliveryExample.Server);
  function choice(tool: typeof tools[number])
  {
    return { name: tool.name, revision: tool.revision,
      reviewDigest: toolReviewDigest(tool), mode: NativeTool.Allow };
  }
  const choices = tools.map(choice);
  const reviewedServer = { serverId: DeliveryExample.Server,
    catalogueDigest: catalogue.schemaDigest, connectionId: 'server', accountMode: NativeTool.NoAccount,
    policyRevision: policy.policyRevision, reviewedBy: ActorId.Alice, tools: choices };
  await setup.save(DeliveryExample.Catalogue, OfferExample.Reviewed, reviewedServer, false);
  const publishedServer = {
    serverId: DeliveryExample.Server, publishedBy: ActorId.Alice,
  };
  await setup.save(DeliveryExample.Catalogue, 'mcp.server_published', publishedServer, false);
  setup.append.mockClear();
  const deployment = await initialQualificationFixture();
  const pending = { type: OfferExample.Pending, loadId: '11111111-1111-4111-8111-111111111111',
    silo: 'test', requesterId: ActorId.Alice, assistantId: NativeTool.Assistant, computerId: 'computer',
    conversationId: 'conversation', turnId: ContextExample.TurnId, threadId: DeliveryExample.Thread,
      generation: 1,
    inputGeneration: 1, expiresAt: setup.input.grant.expires };
  return { ...setup, deployment, pending };
}

/** Deliver a matching load request and consume its receipt only once. */
async function preparesSavedRecall()
{
  const setup = await recallLoadFixture();
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  const expected = { ...setup.pending, type: OfferExample.Load, tools: rememberOffer() };
  const requestCheck = expect(load.request);
  requestCheck.toEqual(expected);
  const stringifyCheck = expect(JSON.stringify(load.request));
  stringifyCheck.not.toContain(setup.input.caller);
  const stringifyCheckAgain = expect(JSON.stringify(load.request));
  stringifyCheckAgain.not.toContain(NativeTool.Qualification);
  const reply = { ...setup.pending, type: OfferExample.Loaded };
  const tools = await load.complete(reply);
  const toolsCheck = expect(tools);
  toolsCheck.toEqual(rememberOffer());
  assert.equal(checkPrivateTurnTools(tools, setup.input), true);
  await assert.rejects(load.complete(reply), unavailableContext);
}
it('prepares saved recall and accepts one exact discovery receipt without wire approval',
  preparesSavedRecall);

const changedReceipts = [
  { loadId: '22222222-2222-4222-8222-222222222222' }, { threadId: 'other' },
  { requesterId: ActorId.Bob }, { conversationId: 'other' }, { turnId: 'other' },
  { assistantId: 'other' }, { computerId: 'other' }, { silo: 'other' },
  { generation: 2 }, { inputGeneration: 2 }, { expiresAt: 1 }, { extra: true },
  { type: OfferExample.Pending },
];

/** Reject changed identity or expiry values in a discovery receipt. */
async function refusesDiscoveryReceipt(change: typeof changedReceipts[number])
{
  const setup = await recallLoadFixture();
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  const reply = { ...setup.pending, type: OfferExample.Loaded, ...change };
  await assert.rejects(load.complete(reply), unavailableContext);
  const correct = { ...setup.pending, type: OfferExample.Loaded };
  await assert.rejects(load.complete(correct), unavailableContext);
}
it.each(changedReceipts)('consumes a refused discovery receipt without retry: %j',
  refusesDiscoveryReceipt);

const discoveryChanges = [DeliveryExample.Removal, OfferExample.Demotion, DeliveryExample.Grant,
  DeliveryExample.Policy, NativeTool.Qualification,
  DeliveryExample.Replacement, DeliveryExample.Closure, OfferExample.Stop, DeliveryExample.Caller,
    OfferExample.Activity] as const;

/** Confirm the caller and permissions again after discovery. */
async function rechecksAfterDiscovery(change: typeof discoveryChanges[number])
{
  const setup = await recallLoadFixture();
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  if (change === DeliveryExample.Removal)
    await removal(setup);
  if (change === OfferExample.Demotion) {
    const demotedMember = {
      memberId: ActorId.Alice, previousRole: AccessRole.Owner, newRole: AccessRole.Member,
        changedBy: ActorId.Owner,
    };
    await setup.save('member-alice', SharedEvent.MemberRoleChanged, demotedMember);
  }
  if (change === DeliveryExample.Grant) {
    const revokedGrant = { resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
      granteeKind: NativeTool.Assistant, granteeId: NativeTool.Assistant, revokedBy: ActorId.Owner };
    await setup.save(grantSubject, 'grant.revoked', revokedGrant, false);
  }
  if (change === DeliveryExample.Policy) {
    const unpublishedServer = {
      serverId: DeliveryExample.Server, unpublishedBy: ActorId.Alice,
    };
    await setup.save(DeliveryExample.Catalogue, 'mcp.server_unpublished', unpublishedServer, false);
  }
  if (change === NativeTool.Qualification)
    setup.deployment.remove();
  if (change === DeliveryExample.Caller)
    setup.registration.close();
  if (change === DeliveryExample.Replacement) {
    const replacedComputer = {
      assistantId: NativeTool.Assistant, computerId: 'computer', generation: 2,
        podUid: DeliveryExample.Replacement,
    };
    await setup.save('computer-assistant', SharedEvent.ComputerReady, replacedComputer, false);
  }
  if (change === DeliveryExample.Closure) {
    const closedConversation = {
      conversationId: 'conversation', closedBy: ActorId.Alice,
    };
    await setup.save(OfferExample.Conversation, 'conversation.closed', closedConversation, false);
  }
  if (change === OfferExample.Stop) {
    const stoppedTurn = {
      conversationId: 'conversation', turnId: ContextExample.TurnId, requestedBy: ActorId.Alice,
    };
    await setup.save(OfferExample.Conversation, 'agent.turn_stop_requested', stoppedTurn, false);
  }
  if (change === OfferExample.Activity) {
    const neighbourTurn = {
      conversationId: 'conversation', turnId: 'neighbour', assistantId: NativeTool.Assistant,
    };
    await setup.save(OfferExample.Conversation, SharedEvent.TurnStarted, neighbourTurn, false);
    const uploadedFile = {
      conversationId: 'conversation', fileId: 'file', uploadedBy: ActorId.Alice, name: 'safe.txt',
      size: 1, sha256: 'a'.repeat(64), mime: 'text/plain', objectKey: 'fixture',
    };
    await setup.save(OfferExample.Conversation, 'file.uploaded', uploadedFile, false);
  }
  const reply = { ...setup.pending, type: OfferExample.Loaded };
  if (change === OfferExample.Activity) {
    const completeCheck = expect(await load.complete(reply));
    completeCheck.toEqual(rememberOffer());
  } else if (change === DeliveryExample.Removal) {
    setup.deployment.remove();
    await assert.rejects(load.complete(reply), MemberAccessRefused);
  } else {
    await assert.rejects(load.complete(reply), unavailableContext);
  }
}
it.each(discoveryChanges)('rechecks saved access and identity after discovery: %s',
  rechecksAfterDiscovery);

/** Reject a mismatched request before reading access data. */
async function refusesInitialReceipt(change: typeof changedReceipts[number])
{
  const setup = await recallLoadFixture();
  const pending = { ...setup.pending, ...change };
  await assert.rejects(preparePersonalRecallLoad(setup.input, pending), unavailableContext);
  const membershipCheck = expect(setup.check);
  membershipCheck.not.toHaveBeenCalled();
}
const changedPendingReceipts = changedReceipts.slice(1, -1);
it.each(changedPendingReceipts)('refuses changed pending identity before discovery: %j',
  refusesInitialReceipt);

async function ignoresClaimedPreparation()
{
  const setup = await recallLoadFixture();
  setup.input.turn.firstClose = { sequence: 999, status: WorkStatus.Failed };
  setup.input.qualification.result = 'FAIL';
  setup.state.policyTools[0]!.mode = NativeTool.Blocked;
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  const reply = { ...setup.pending, type: OfferExample.Loaded };
  const completeCheck = expect(await load.complete(reply));
  completeCheck.toEqual(rememberOffer());
  const readServerCheck = expect(setup.input.readServer);
  readServerCheck.not.toHaveBeenCalled();
}
it('reads saved admission, policy and deployment instead of supplied preparation objects',
  ignoresClaimedPreparation);

async function refusesLateDiscovery()
{
  const setup = await recallLoadFixture();
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  const late = performance.now() + 10_001;
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(late);
  const reply = { ...setup.pending, type: OfferExample.Loaded };
  await assert.rejects(load.complete(reply), unavailableContext);
}
it('does not extend the preparation deadline while discovery is missing', refusesLateDiscovery);

async function loadedRecallFixture()
{
  const setup = await recallLoadFixture();
  const journey = memoryJourney(setup.input.store, 'test', 'conversation');
  const fact = { ...journey.memoryWrittenExample, scopeId: journey.scopeId, memoryId: DeliveryExample.Fact };
  await journey.append(`scope-${journey.scopeId}`, 'memory.written', fact);
  await journey.append(OfferExample.Conversation, ContextExample.Recorded, journey.prepared);
  await journey.load();
  for (const [granteeKind, granteeId] of [[AccessRole.Member, ActorId.Alice], [NativeTool.Assistant,
    NativeTool.Assistant]]) {
    const grant = { resourceType: DeliveryExample.Read, resourceId: journey.scopeId,
      granteeKind, granteeId, grantedBy: ActorId.Alice };
    await setup.save(grantStream(DeliveryExample.Read, journey.scopeId), SharedEvent.GrantGiven, grant);
  }
  const conversations = setup.input.store.readStream(OfferExample.Conversation);
  for await (const row of conversations) {
    if (row.event.type === SharedEvent.ConversationCreated) {
      await setup.auth.handler.handle(row.event, noSql);
    }
  }
  setup.append.mockClear();
  return { ...setup, journey };
}

async function invalidateRecall(setup: Awaited<ReturnType<typeof loadedRecallFixture>>,
  kind: typeof OfferExample.Corrected | typeof OfferExample.Forgotten)
{
  const appendCheck = expect(setup.append);
  appendCheck.not.toHaveBeenCalled();
  await setup.journey.change(kind);
  const invalidateCheck = expect(await setup.journey.invalidate());
  invalidateCheck.toMatchObject({ status: ContextExample.Invalidated });
  setup.append.mockClear();
  const chat = await readChatFacts(setup.input.store, 'test', 'conversation', ContextExample.TurnId);
  const memoryContextCheck = expect(chat.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated,
    references: [setup.journey.reference] });
  assert.equal(chat.turnEnded, false);
  assert.equal(setup.input.callers.check(setup.input.grant), true);
  // Leave the Stop reaction pending so only the saved invalidation can refuse recall.
  const rows = setup.input.store.readStream(OfferExample.Conversation);
  for await (const row of rows) {
    assert.notEqual(row.event.type, 'agent.turn_stop_requested');
  }
}

for (const stage of [OfferExample.BeforePreparation, OfferExample.BeforeCompletion,
  OfferExample.DuringCompletion] as const) {
  async function refusesInvalidatedRecall(kind: typeof OfferExample.Corrected | typeof OfferExample.Forgotten)
  {
    const setup = await loadedRecallFixture();
    if (stage === OfferExample.BeforePreparation) {
      await invalidateRecall(setup, kind);
      await assert.rejects(preparePersonalRecallLoad(setup.input, setup.pending), unavailableContext);
      return;
    }
    const load = await preparePersonalRecallLoad(setup.input, setup.pending);
    const reply = { ...setup.pending, type: OfferExample.Loaded };
    if (stage === OfferExample.BeforeCompletion) {
      await invalidateRecall(setup, kind);
      await assert.rejects(load.complete(reply), unavailableContext);
    } else {
      const waiting = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      async function delayedPermission(...args: Parameters<typeof setup.realCheck>)
      {
        waiting.resolve();
        await resume.promise;
        return setup.realCheck(...args);
      }
      setup.check.mockImplementationOnce(delayedPermission);
      const completion = load.complete(reply);
      const refused = assert.rejects(completion, unavailableContext);
      await waiting.promise;
      await invalidateRecall(setup, kind);
      resume.resolve();
      await refused;
    }
    await assert.rejects(load.complete(reply), unavailableContext);
  }
  it.each([OfferExample.Corrected, OfferExample.Forgotten] as const)(
    `refuses recall when loaded memory is %s ${stage} with Stop delayed`, refusesInvalidatedRecall);
}

async function refusesEndedMemoryContext()
{
  const setup = await loadedRecallFixture();
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  const appendCheck = expect(setup.append);
  appendCheck.not.toHaveBeenCalled();
  const ended = { ...setup.journey.prepared, action: ContextExample.Ended, reason: ContextExample.Ended };
  await setup.journey.append(OfferExample.Conversation, ContextExample.Recorded, ended);
  setup.append.mockClear();
  const reply = { ...setup.pending, type: OfferExample.Loaded };
  await assert.rejects(load.complete(reply), unavailableContext);
}
it('refuses discovery completion after saved memory ended without a turn-end event',
  refusesEndedMemoryContext);

async function refusesLatePreparationCancellation(stage: typeof NativeTool.Access | typeof OfferExample.Activity)
{
  const setup = await recallLoadFixture();
  const waiting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const readHead = setup.input.store.head.bind(setup.input.store);
  let historyDeadline: number | undefined;
  let conversationReads = 0;
  let delayed = false;
  async function delayedHead(...args: Parameters<typeof readHead>)
  {
    const position = await readHead(...args);
    if (args[0] === undefined && historyDeadline === undefined) {
      historyDeadline = args[1];
    }
    if (args[0] === OfferExample.Conversation) {
      conversationReads += 1;
    }
    const finalAccess = stage === NativeTool.Access && conversationReads === 2
      && args[0] === DeliveryExample.Catalogue && args[1] === historyDeadline;
    const finalActivity = stage === OfferExample.Activity && conversationReads === 3
      && args[0] === OfferExample.Conversation;
    if (!delayed && (finalAccess || finalActivity)) {
      delayed = true;
      waiting.resolve();
      await resume.promise;
    }
    return position;
  }
  const headSpy = vi.spyOn(setup.input.store, 'head');
  headSpy.mockImplementation(delayedHead);
  const preparation = preparePersonalRecallLoad(setup.input, setup.pending);
  const refused = assert.rejects(preparation, unavailableContext);
  await waiting.promise;
  setup.registration.close();
  resume.resolve();
  await refused;
}
it.each([NativeTool.Access, OfferExample.Activity] as const)(
  'refuses recall preparation when its caller closes during final %s confirmation',
  refusesLatePreparationCancellation);

for (const stage of [OfferExample.BeforeCompletion, OfferExample.DuringCompletion] as const) {
  async function refusesChangedReference(kind: typeof OfferExample.Corrected | typeof OfferExample.Forgotten)
  {
    const setup = await loadedRecallFixture();
    const load = await preparePersonalRecallLoad(setup.input, setup.pending);
    const reply = { ...setup.pending, type: OfferExample.Loaded };
    async function changeReference()
    {
      const appendCheck = expect(setup.append);
      appendCheck.not.toHaveBeenCalled();
      await setup.journey.change(kind);
      setup.append.mockClear();
      const chat = await readChatFacts(setup.input.store, 'test', 'conversation', ContextExample.TurnId);
      assert.equal(chat.memoryContext?.status, ContextExample.Loaded);
    }
    if (stage === OfferExample.BeforeCompletion) {
      await changeReference();
      await assert.rejects(load.complete(reply), unavailableContext);
      return;
    }
    const waiting = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    async function delayedPermission(...args: Parameters<typeof setup.realCheck>)
    {
      waiting.resolve();
      await resume.promise;
      return setup.realCheck(...args);
    }
    setup.check.mockImplementationOnce(delayedPermission);
    const completion = load.complete(reply);
    const refused = assert.rejects(completion, unavailableContext);
    await waiting.promise;
    await changeReference();
    resume.resolve();
    await refused;
  }
  it.each([OfferExample.Corrected, OfferExample.Forgotten] as const)(
    `refuses a loaded reference %s ${stage} while invalidation is pending`, refusesChangedReference);
}

/** Permit only live references from the current discovery request. */
async function acceptsCurrentLoadedReferences()
{
  const setup = await loadedRecallFixture();
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  const reply = { ...setup.pending, type: OfferExample.Loaded };
  const tools = await load.complete(reply);
  const toolsCheck = expect(tools);
  toolsCheck.toEqual(rememberOffer());
  assert.equal(checkPrivateTurnTools(tools, setup.input), true);
}
it('accepts recall discovery while loaded references are still current',
  acceptsCurrentLoadedReferences);

/** Reject the older snapshot when a second Recall finishes first. */
async function refusesCompetingRecallLoad()
{
  const setup = await loadedRecallFixture();
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  const waiting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  async function delayedPermission(...args: Parameters<typeof setup.realCheck>)
  {
    waiting.resolve();
    await resume.promise;
    return setup.realCheck(...args);
  }
  setup.check.mockImplementationOnce(delayedPermission);
  const reply = { ...setup.pending, type: OfferExample.Loaded };
  const completion = load.complete(reply);
  const refused = assert.rejects(completion, unavailableContext);
  await waiting.promise;
  const appendCheck = expect(setup.append);
  appendCheck.not.toHaveBeenCalled();
  const otherFact = { ...setup.journey.memoryWrittenExample,
    scopeId: setup.journey.scopeId, memoryId: 'other' };
  await setup.journey.append(`scope-${setup.journey.scopeId}`, 'memory.written', otherFact);
  const otherReference = { ...setup.journey.reference, memoryId: 'other' };
  const otherCall = { callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64) };
  await setup.journey.load([otherReference], otherCall);
  setup.append.mockClear();
  resume.resolve();
  await refused;
}
it('refuses completion when another recall loads references after its snapshot',
  refusesCompetingRecallLoad);

/** Recheck membership after discovery and before releasing credentials. */
async function confirmsRecallBeforeRelease()
{
  const setup = await recallLoadFixture();
  const load = await preparePersonalRecallLoad(setup.input, setup.pending);
  await assert.rejects(load.confirm(), unavailableContext);
  const reply = { ...setup.pending, type: OfferExample.Loaded };
  await load.complete(reply);
  assert.equal(await load.confirm(), undefined);
  await removal(setup);
  setup.deployment.remove();
  await assert.rejects(load.confirm(), MemberAccessRefused);
}
it('requires completed discovery and repeats membership before releasing credentials',
  confirmsRecallBeforeRelease);
