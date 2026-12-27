/** @file Require an owner's saved approval before the agent can use a company credential. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { databases, openfga } from '@opencrane/authz/testing';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { pgDb } from '@opencrane/projections/postgres';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

import { confirmCredentialRelease } from '../../../../../libs/models/main/src/credential-release.ts';
import { ApprovalEvent } from '../../tools/approvals/decisions/examples.ts';
import { ProfileEvent } from '../../support/connections/profiles/receipt-examples.ts';
import { SharedEvent } from '../../conversations/examples.ts';
import { routineCompanyAskFacts } from '../../../../../libs/models/main/src/routine-company-release.ts';
import { proveRoutineSuccess } from '../../../src/routines/recovery/routine-success.ts';
import { readyHistory } from '../../support/routines/company/history.ts';
import { RoutineExample, RoutineRecord } from '../examples.ts';
import {
  ApprovalActor,
  ApprovalField,
  ApprovalState,
  BrokerExample,
  BrokerResult,
  BrokerTime,
  CompanyTool,
  CompanyToolMode,
} from '../../support/routines/company/examples.ts';
import type { BrokerOccurrence, FixtureOptions } from '../../support/routines/company/broker.types.ts';

type PreparedHistory = Awaited<ReturnType<typeof readyHistory>>;
type Release = ReturnType<typeof approvedRelease>;

let nats: Awaited<ReturnType<typeof natsFixture>>;
let storage: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let serial = 0;
beforeAll(async function start()
{
  nats = await natsFixture();
  storage = await databases();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, RoutineExample.Silo);
}, BrokerTime.SetupMs);
afterAll(async function stop()
{
  await fga?.close();
  await storage?.close();
  await nats?.close();
});

/** Project the member and grant before the broker checks the owner's current access. */
async function grantAccess(userId: string, serverId: string)
{
  const member = {
    memberId: userId, role: BrokerExample.Member, email: `${userId}@example.test`, displayName: userId,
  };
  const joined = envelope(RoutineExample.Silo, `member-${userId}`, SharedEvent.MemberJoined, member);
  const granted = {
    resourceType: BrokerExample.ToolServer, resourceId: serverId, granteeKind: BrokerExample.Member,
    granteeId: userId, grantedBy: ApprovalActor.Admin,
  };
  const subject = grantStream(BrokerExample.ToolServer, serverId);
  const grant = envelope(RoutineExample.Silo, subject, SharedEvent.GrantGiven, granted);
  await nats.seed([joined, grant]);
  const auth = memberAuthorisation(binding);
  const db = pgDb(storage.queue);
  await auth.handler.handle(joined, db);
  await auth.handler.handle(grant, db);
  return auth;
}

/** Bind the account, catalogue and access revisions to a single tool call. */
function approvedRelease(owner: BrokerOccurrence, requestId: string,
  prepared: PreparedHistory | undefined, options: FixtureOptions)
{
  const { userId, serverId, profileId, routineId, occurrenceId } = owner;
  const issuedAt = Date.now();
  const approvalId = digest(['approval', requestId]);
  const release = {
    requestId, permitId: requestId, leaseId: requestId, purpose: BrokerExample.ToolCall,
    userId, ownerId: userId, ownerKind: BrokerExample.Company,
    assistantId: BrokerExample.Assistant, computerId: BrokerExample.Computer, computerGeneration: 1,
    conversationId: BrokerExample.Conversation, turnId: BrokerExample.Turn, threadId: BrokerExample.Thread,
    serverId, toolName: options.toolName ?? CompanyTool.Read,
    argumentsDigest: 'a'.repeat(BrokerExample.DigestLength),
    connectionId: BrokerExample.Connection, profileId, generation: 1,
    profileRevision: prepared?.profileRevision ?? 1,
    connectionRevision: prepared?.profileRevision ?? 1,
    selectionRevision: prepared?.selectionRevision ?? 1,
    policyRevision: prepared?.policyRevision ?? 1,
    accountDigest: prepared?.evidence.accountDigest ?? 'b'.repeat(BrokerExample.DigestLength),
    scopeDigest: digest(prepared?.evidence.scopes ?? []),
    routineId, occurrenceId, companyAccountId: BrokerExample.Account,
    schemaDigest: prepared?.catalogueDigest ?? 'd'.repeat(BrokerExample.DigestLength),
    toolRevision: prepared?.schemaDigest ?? 'd'.repeat(BrokerExample.DigestLength),
    payingGroupId: BrokerExample.Payer, issuedAt, expiresAt: issuedAt + BrokerTime.ReleaseMs,
    approvalId, rootId: BrokerExample.Root, destinationDigest: digest('https://example.test'),
  };
  return release;
}

/** Save approval evidence independently so a test can change just one reviewed field. */
async function recordApproval(release: Release, options: FixtureOptions)
{
  const { routineId, occurrenceId, requestId, approvalId, userId, serverId, issuedAt } = release;
  const expiry = new Date(issuedAt + BrokerTime.ApprovalMs);
  const changed = options.changedApproval;
  const routine = { routineId,
    occurrenceId: changed === ApprovalField.Occurrence ? BrokerExample.Replacement : occurrenceId,
    rootId: changed === ApprovalField.Root ? BrokerExample.Replacement : release.rootId,
    threadId: changed === ApprovalField.Thread ? BrokerExample.Replacement : release.threadId,
    payingGroupId: changed === ApprovalField.Payer ? BrokerExample.Replacement : release.payingGroupId,
    profileId: release.profileId,
    profileRevision: changed === ApprovalField.Profile ? release.profileRevision + 1 :
      release.profileRevision,
    connectionRevision: changed === ApprovalField.Connection ? release.connectionRevision + 1 :
      release.connectionRevision,
    selectionRevision: release.selectionRevision,
    companyAccountId: changed === ApprovalField.Account ?
      BrokerExample.Replacement : release.companyAccountId,
    accountDigest: release.accountDigest, scopeDigest: release.scopeDigest,
    destinationDigest: changed === ApprovalField.Destination ? digest('https://other.example') :
      release.destinationDigest };
  const request = envelope(RoutineExample.Silo, `approval-${approvalId}`, ApprovalEvent.Requested, {
    approvalId, conversationId: release.conversationId, turnId: release.turnId,
    assistantId: release.assistantId,
    requesterId: changed === ApprovalField.Owner ? ApprovalActor.Successor : userId,
    tool: release.toolName, serverId, toolRevision: release.toolRevision,
    schemaDigest: changed === ApprovalField.Schema ?
      digest(BrokerExample.Replacement) : release.schemaDigest,
    connectionId: release.connectionId, profile: release.profileId,
    policySequence: release.policyRevision, digestVersion: 'lossless-json-v1',
    argumentsDigest: changed === ApprovalField.Arguments ? digest(BrokerExample.Replacement) :
      release.argumentsDigest,
    expiresAt: expiry.toISOString(), stepUp: false,
    ...(options.missingFields ? { missingFields: ['target'] } : {}),
    review: 'Saved conversation prose', reviewDigest: digest('review'),
    routine,
  });
  const decidedBy = options.decisionActor ?? userId;
  const approved = envelope(RoutineExample.Silo, `approval-${approvalId}`, ApprovalEvent.Decided, {
    approvalId, decidedBy,
    decision: options.approvalState === ApprovalState.Denied ?
      BrokerResult.Rejected : ApprovalState.Approved,
  });
  approved.source = RoutineExample.Server;
  approved.principal = { kind: RoutineExample.Human, id: decidedBy };
  const used = envelope(RoutineExample.Silo, `approval-${approvalId}`, ApprovalEvent.Used, {
    approvalId, permitId: requestId,
  });
  const approvalRows = [request];
  if (options.approvalState !== ApprovalState.Requested)
    approvalRows.push(approved);
  if (!options.approvalState || options.approvalState === ApprovalState.Denied ||
      options.approvalState === ApprovalState.UsedTwice) {
    approvalRows.push(used);
  }
  if (options.approvalState === ApprovalState.UsedTwice) {
    approvalRows.push(envelope(RoutineExample.Silo, `approval-${approvalId}`, ApprovalEvent.Used, {
      approvalId, permitId: 'another-request',
    }));
  }
  await nats.seed(approvalRows);
}

/** Count only callers that resolved their release during a concurrent attempt. */
function succeeded(item: Pick<PromiseSettledResult<void>, 'status'>)
{
  return item.status === BrokerResult.Fulfilled;
}

/** Prepare a valid company decision and return the broker's original release and access checks. */
async function fixture(options: FixtureOptions = {})
{
  serial += 1;
  const userId = `owner${serial}`;
  const serverId = `server${serial}`;
  const profileId = `profile${serial}`;
  const requestId = options.successRequestId ?? `request${serial}`;
  const decisionId = `decision${serial}`;
  const routineId = `routine${serial}`;
  const occurrenceId = `occurrence${serial}`;
  const auth = await grantAccess(userId, serverId);
  const owner = { userId, serverId, profileId, routineId, occurrenceId };
  const prepared = options.ready === false ? undefined : await readyHistory(nats, owner, options);
  const release = approvedRelease(owner, requestId, prepared, options);
  const { approvalId } = release;
  if (!options.missingApproval) {
    await recordApproval(release, options);
  }
  const decision = envelope(RoutineExample.Silo, `decision-${requestId}`, ApprovalEvent.Recorded, {
    requestId, requesterId: userId, assistantId: BrokerExample.Assistant,
    conversationId: BrokerExample.Conversation,
    turnId: BrokerExample.Turn, permitId: requestId, serverId,
    toolName: options.toolName ?? CompanyTool.Read, route: BrokerExample.Route,
    outcome: BrokerResult.Allow, reason: options.wrongDecision ? BrokerResult.Policy : BrokerResult.Approval,
    ...(options.successRequestId ? { callId: BrokerExample.Call } : {}),
    contextDigest: 'e'.repeat(BrokerExample.DigestLength), release,
  }, decisionId);
  decision.correlation.approval = approvalId;
  await nats.seed([decision]);
  const loadConfiguration = prepared?.personal.loadConfiguration ?? function emptyConfiguration()
  {
    return Promise.resolve({});
  };
  function readProfile()
  {
    return prepared?.evidence;
  }
  const rights = { owner: true, assistant: true, payer: true, computer: true,
    root: true, thread: true };
  async function prepareAccess()
  {
    const fresh = await authorityFence(nats.store, performance.now(), [
      `member-${userId}`, grantStream(BrokerExample.ToolServer, serverId),
      'assistant-assistant', 'team-payer']);
    async function checkAccess()
    {
      const currentRights = Object.values(rights);
      if (currentRights.includes(false)) {
        throw new Error(BrokerExample.Revoked);
      }
      const member = await auth.check(userId, BrokerExample.Member);
      const use = await auth.use(BrokerExample.Person, userId, BrokerExample.ToolServer, serverId);
      if (!member.allowed || !use.allowed) {
        throw new Error(BrokerExample.Revoked);
      }
      await fresh();
    }
    return { deadline: fresh.deadline, checkAccess };
  }
  function confirm(action: typeof BrokerExample.Claim | typeof BrokerExample.Recover = BrokerExample.Claim)
  {
    const request = {
      requesterId: userId, decisionId, release, loadConfiguration, readCompanyProfile: readProfile,
    };
    return confirmCredentialRelease(nats.store, RoutineExample.Silo, request, prepareAccess, action);
  }
  return { userId, serverId, requestId, approvalId, release, prepared, rights, auth, confirm };
}

it('refuses a company release without a used owner Ask', async function missingAsk()
{
  const test = await fixture({ missingApproval: true });
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
  assert.equal(await nats.store.head(`credential-${test.requestId}`), 0);
});

it.each(Object.values(ApprovalField))(
  'refuses a changed %s in the saved owner Ask', async function changedAsk(field)
  {
    const test = await fixture({ changedApproval: field });
    const confirmation = expect(test.confirm());
    await confirmation.rejects.toThrow(BrokerResult.Refused);
    assert.equal(await nats.store.head(`credential-${test.requestId}`), 0);
  });

it('lets the matching owner request reach a recording upstream once',
  async function oneCompanyCall()
  {
    const test = await fixture();
    const calls: string[] = [];
    async function dispatch()
    {
      await test.confirm();
      calls.push(test.requestId);
    }
    const outcomes = await Promise.allSettled([dispatch(), dispatch()]);
    const successful = outcomes.filter(succeeded);
    const successfulCheck = expect(successful);
    successfulCheck.toHaveLength(1);
    const callsCheck = expect(calls);
    callsCheck.toEqual([test.requestId]);
  });

it('audits one approved owner Ask for an Ask-mode tool', async function approvedAskTool()
{
  const test = await fixture({ toolMode: CompanyToolMode.Ask });
  const rows = await history(nats.store, `mcp-${test.serverId}`, RoutineExample.Silo);
  const policy = toolPolicyFromRows(rows);
  function matchesRequestedTool(tool: typeof policy.tools[number])
  {
    return tool.name === test.release.toolName;
  }
  const requestedTool = policy.tools.find(matchesRequestedTool);
  assert.equal(requestedTool?.mode, CompanyToolMode.Ask);
  const confirmation = expect(test.confirm());
  await confirmation.resolves.toMatchObject({ status: RoutineExample.Confirmed });
  const headCheck = expect(await nats.store.head(`credential-${test.requestId}`));
  headCheck.toBeGreaterThan(0);
});

it('accepts an owner Ask after an unchanged catalogue refresh',
  async function refreshedAskTool()
  {
    const test = await fixture({ toolMode: CompanyToolMode.Ask, unchangedCatalogue: true });
    const rows = await history(nats.store, `mcp-${test.serverId}`, RoutineExample.Silo);
    const policy = toolPolicyFromRows(rows);
    function matchesRequestedTool(tool: typeof policy.tools[number])
    {
      return tool.name === test.release.toolName;
    }
    const requestedTool = policy.tools.find(matchesRequestedTool);
    assert.equal(requestedTool?.mode, CompanyToolMode.Ask);
    const sequenceCheck = expect(policy.sequence);
    sequenceCheck.toBeGreaterThan(test.release.policyRevision);
    assert.equal(policy.policyRevision, test.release.policyRevision);
    const confirmation = expect(test.confirm());
    await confirmation.resolves.toMatchObject({ status: RoutineExample.Confirmed });
    const headCheck = expect(await nats.store.head(`credential-${test.requestId}`));
    headCheck.toBeGreaterThan(0);
  });

it.each(Object.values(ApprovalState))(
  'refuses a %s Ask without one valid use', async function unusableAsk(state)
  {
    const test = await fixture({ approvalState: state });
    const confirmation = expect(test.confirm());
    await confirmation.rejects.toThrow(BrokerResult.Refused);
  });

it('refuses approval when consequence fields are missing', async function incompleteAsk()
{
  const test = await fixture({ missingFields: true });
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
});

it.each(Object.values(ApprovalActor))(
  'refuses a decision by %s in place of the original owner', async function foreignActor(actor)
  {
    const test = await fixture({ decisionActor: actor });
    const confirmation = expect(test.confirm());
    await confirmation.rejects.toThrow(BrokerResult.Refused);
  });

it('refuses an allowed decision that did not consume the saved Ask',
  async function unlinkedDecision()
  {
    const test = await fixture({ wrongDecision: true });
    const confirmation = expect(test.confirm());
    await confirmation.rejects.toThrow(BrokerResult.Refused);
  });

it('refuses a Block saved after the owner approved', async function blockedTool()
{
  const test = await fixture({ toolMode: CompanyToolMode.Block,
    accountScopes: [BrokerExample.Identity, CompanyTool.Read, CompanyTool.Write] });
  const rows = await history(nats.store, `mcp-${test.serverId}`, RoutineExample.Silo);
  const policy = toolPolicyFromRows(rows);
  assert.equal(policy.policyRevision, test.release.policyRevision);
  assert.equal(policy.tools[0]?.mode, CompanyToolMode.Block);
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
  assert.equal(await nats.store.head(`credential-${test.requestId}`), 0);
});

it('refuses an expired owner Ask without calling the recorded upstream',
  async function expiredAsk()
  {
    const test = await fixture();
    const calls: string[] = [];
    async function dispatch()
    {
      await routineCompanyAskFacts(nats.store, RoutineExample.Silo, test.release,
        performance.now() + BrokerTime.HistoryMs);
      calls.push(test.requestId);
    }
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(test.release.issuedAt + BrokerTime.ApprovalMs + 1);
    try {
      const confirmation = expect(dispatch());
      await confirmation.rejects.toThrow(BrokerResult.Refused);
      const callsCheck = expect(calls);
      callsCheck.toHaveLength(0);
    } finally {
      clock.mockRestore();
    }
  });

it('reads a waiting Ask without saving a decision or calling upstream',
  async function waitingRead()
  {
    const test = await fixture({ approvalState: ApprovalState.Requested });
    const before = await nats.store.head(`approval-${test.approvalId}`);
    const waiting = expect(routineCompanyAskFacts(nats.store, RoutineExample.Silo, test.release,
      performance.now() + BrokerTime.HistoryMs));
    await waiting.rejects.toThrow(BrokerResult.Refused);
    assert.equal(await nats.store.head(`approval-${test.approvalId}`), before);
    assert.equal(await nats.store.head(`credential-${test.requestId}`), 0);
  });

it('audits one bound company request without releasing material', async function boundAccount()
{
  const test = await fixture();
  const validated = decisionRecordedDataSchema.shape.release?.safeParse(test.release);
  assert.equal(validated?.success, true);
  const first = await test.confirm();
  const firstCheck = expect(first);
  firstCheck.toMatchObject({ status: RoutineExample.Confirmed });
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
  const confirmCheck = expect(await test.confirm(BrokerExample.Recover));
  confirmCheck.toEqual(first);
  const rows = await history(nats.store, `credential-${test.requestId}`, RoutineExample.Silo);
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(1);
  const dataCheck = expect(rows[0]!.event.data);
  dataCheck.toMatchObject({ userId: test.userId,
    companyAccountId: BrokerExample.Account, ownerKind: BrokerExample.Company });
});

it('accepts a successful call after the existing company release audit',
  async function auditedSuccess()
  {
    const nextSerial = String(serial + 1);
    const test = await fixture({
      successRequestId: `00000000-0000-4000-8000-${nextSerial.padStart(12, '0')}`,
    });
    const confirmation = expect(test.confirm());
    await confirmation.resolves.toMatchObject({ status: RoutineExample.Confirmed });
    const release = test.release;
    const call = { conversationId: release.conversationId, turnId: release.turnId,
      callId: BrokerExample.Call, serverId: release.serverId, toolName: release.toolName };
    const started = new Date();
    const upstream = envelope(RoutineExample.Silo, `decision-${release.requestId}`, RoutineRecord.Dispatch, {
      ...call, requestId: release.requestId, logicalRequestId: '2'.repeat(BrokerExample.DigestLength),
      startedAt: started.toISOString(), durationMs: 3, outcome: BrokerResult.Responded,
      evidence: BrokerResult.Response,
    });
    await nats.seed([upstream]);
    const privateResult = envelope(RoutineExample.Silo, `conversation-${release.conversationId}`,
      'agent.tool_call_finished', { ...call, status: BrokerResult.Completed });
    privateResult.source = BrokerExample.Bridge;
    privateResult.principal = { kind: BrokerExample.Agent, id: release.assistantId };
    await nats.seed([privateResult]);
    const resultReference = { eventId: privateResult.id,
      position: await nats.store.head(privateResult.subject) };
    const reservationId = `model-hold-${release.requestId}`;
    const modelCall = { model: 'gpt-6-luna', priceTableId: 'openai-2026-10-02-all-eur95',
      computerId: release.computerId, generation: release.computerGeneration,
      requesterId: release.userId, assistantId: release.assistantId,
      conversationId: release.conversationId, turnId: release.turnId,
      threadId: release.threadId, payingGroupId: release.payingGroupId,
      contextDigest: '1'.repeat(BrokerExample.DigestLength) };
    const hold = envelope(RoutineExample.Silo, BrokerExample.Budget, 'budget.reserved', {
      reservationId, permitId: reservationId, amountCents: 500,
      rootId: release.rootId, payingGroupId: release.payingGroupId,
      assistantId: release.assistantId, modelCall,
    });
    const settlement = envelope(RoutineExample.Silo, BrokerExample.Budget, 'budget.settled', {
      reservationId, permitId: reservationId, settledCents: 260,
    });
    await nats.seed([hold, settlement]);
    const root = { rootId: release.rootId, requesterId: release.userId,
      assistantId: release.assistantId, computerId: release.computerId,
      generation: release.computerGeneration, conversationId: release.conversationId,
      turnId: release.turnId, threadId: release.threadId,
      payingGroupId: release.payingGroupId };
    const definition = { connectionId: release.connectionId, profileId: release.profileId,
      profileRevision: release.profileRevision, connectionRevision: release.connectionRevision,
      companyAccountId: release.companyAccountId, ownerId: release.ownerId };
    const budgetRows = await history(nats.store, BrokerExample.Budget, RoutineExample.Silo);
    const evidence = { requestId: release.requestId, resultReference, reservationId };
    const source = { store: nats.store, silo: RoutineExample.Silo };
    const occurrence = {
      root,
      definition,
      routineId: release.routineId,
      occurrenceId: release.occurrenceId,
    };
    const deadline = performance.now() + BrokerTime.HistoryMs;
    const outcome = await proveRoutineSuccess(source, evidence, occurrence, budgetRows, deadline);
    const outcomeCheck = expect(outcome);
    outcomeCheck.toEqual({ resultReference, heldCents: 0, settledCents: 260 });
  });

it('audits a requested tool covered by verified and frozen scopes',
  async function coveredWriteTool()
  {
    const test = await fixture({ toolName: CompanyTool.Write,
      accountScopes: [BrokerExample.Identity, CompanyTool.Read, CompanyTool.Write] });
    const confirmation = expect(test.confirm());
    await confirmation.resolves.toMatchObject({ status: RoutineExample.Confirmed });
    const rows = await history(nats.store, `credential-${test.requestId}`, RoutineExample.Silo);
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(1);
  });

it('refuses when no company profile was selected', async function absentProfile()
{
  const test = await fixture({ ready: false });
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
  assert.equal(await nats.store.head(`credential-${test.requestId}`), 0);
});

it('refuses a personal-only choice for the same owner', async function personalChoice()
{
  const test = await fixture();
  const subject = test.prepared!.selectionSubject;
  const commandId = `personal-${test.requestId}`;
  const selected = envelope(RoutineExample.Silo, subject, ProfileEvent.Selected, {
    action: BrokerExample.Select, userId: test.userId, serverId: test.serverId,
    connectionId: BrokerExample.Connection, profileId: BrokerExample.Personal,
    profileRevision: test.prepared!.personal.revision,
    expectedSequence: test.prepared!.selectionRevision,
  }, digest([RoutineExample.Silo, subject, commandId]));
  selected.source = RoutineExample.Server;
  selected.principal = { kind: RoutineExample.Human, id: test.userId };
  selected.commandId = commandId;
  await nats.seed([selected]);
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
});

it.each(['status', 'accountId', 'generation', 'profileRevision', 'expiresAt'] as const)(
  'refuses changed verified company evidence: %s', async function changedEvidence(field)
  {
    const test = await fixture();
    const evidence = test.prepared!.evidence;
    const changes = { status: RoutineExample.Disabled, accountId: 'other-account',
      generation: 2, profileRevision: evidence.profileRevision + 1, expiresAt: 1 };
    Object.assign(evidence, { [field]: changes[field] });
    const confirmation = expect(test.confirm());
    await confirmation.rejects.toThrow(BrokerResult.Refused);
  });

it('refuses a changed published tool before audit', async function changedTool()
{
  const test = await fixture();
  const changed = envelope(RoutineExample.Silo, `mcp-${test.serverId}`, 'mcp.server_unpublished', {
    serverId: test.serverId, unpublishedBy: ApprovalActor.Admin });
  await nats.seed([changed]);
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
});

it.each([
  { name: 'missing tool mapping', options: { toolName: CompanyTool.Write, missingToolMapping: true,
    accountScopes: [BrokerExample.Identity, CompanyTool.Read, CompanyTool.Write] } },
  { name: 'missing verified scope', options: { toolName: CompanyTool.Write,
    frozenScopes: [BrokerExample.Identity, CompanyTool.Read, CompanyTool.Write] } },
  { name: 'missing frozen scope', options: { toolName: CompanyTool.Write,
    accountScopes: [BrokerExample.Identity, CompanyTool.Read, CompanyTool.Write],
    frozenScopes: [BrokerExample.Identity, CompanyTool.Read] } },
] satisfies { name: string; options: FixtureOptions }[])(
  'refuses a requested tool with a $name', async function missingScope(testCase)
  {
    const test = await fixture(testCase.options);
    const confirmation = expect(test.confirm());
    await confirmation.rejects.toThrow(BrokerResult.Refused);
    assert.equal(await nats.store.head(`credential-${test.requestId}`), 0);
  });

it('refuses when the owner loses their saved tool grant', async function lostGrant()
{
  const test = await fixture();
  const revoked = envelope(RoutineExample.Silo, grantStream(BrokerExample.ToolServer, test.serverId),
    BrokerExample.GrantRevoked, {
    resourceType: BrokerExample.ToolServer, resourceId: test.serverId, granteeKind: BrokerExample.Member,
    granteeId: test.userId, revokedBy: ApprovalActor.Admin });
  await nats.seed([revoked]);
  await test.auth.handler.handle(revoked, pgDb(storage.queue));
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
});

const accessFields = [
  ApprovalField.Owner,
  BrokerExample.Assistant,
  BrokerExample.Payer,
  BrokerExample.Computer,
  BrokerExample.Root,
];
it.each(accessFields)(
  'refuses a stale %s before audit', async function changedAccess(field)
  {
    const test = await fixture();
    Object.assign(test.rights, { [field]: false });
    const confirmation = expect(test.confirm());
    await confirmation.rejects.toThrow(BrokerResult.Refused);
  });

it('does not claim one request twice during concurrent audits', async function concurrent()
{
  const test = await fixture();
  const outcomes = await Promise.allSettled([test.confirm(), test.confirm()]);
  const successful = outcomes.filter(succeeded);
  const successfulCheck = expect(successful);
  successfulCheck.toHaveLength(1);
  const historyCheck = expect(await history(nats.store, `credential-${test.requestId}`,
    RoutineExample.Silo));
  historyCheck.toHaveLength(1);
});

it('does not claim again after a lost audit reply', async function lostReply()
{
  const test = await fixture();
  const append = nats.store.append.bind(nats.store);
  async function uncertain(command: Parameters<typeof append>[0])
  {
    await append(command);
    return { status: BrokerResult.Unavailable, cause: new Error('reply lost') };
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(uncertain);
  const confirmation = expect(test.confirm());
  await confirmation.rejects.toThrow(BrokerResult.Refused);
  const secondAttempt = expect(test.confirm());
  await secondAttempt.rejects.toThrow(BrokerResult.Refused);
  const historyCheck = expect(await history(nats.store, `credential-${test.requestId}`,
    RoutineExample.Silo));
  historyCheck.toHaveLength(1);
});

it('allows unrelated chat activity before a company audit', async function chatActivity()
{
  const test = await fixture();
  await nats.seed([event(`chat-${test.requestId}`, 'conversation-other', SharedEvent.MessagePosted)]);
  const confirmation = expect(test.confirm());
  await confirmation.resolves.toMatchObject({ status: RoutineExample.Confirmed });
});
