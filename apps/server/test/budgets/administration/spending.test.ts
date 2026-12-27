/** @file Check spending changes and receipts across lost replies, replay and revocation. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

import { budgets } from '@opencrane/budgets-accounting';
import { readBudget } from '@opencrane/budgets-pages';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';
import { pgDb } from '@opencrane/projections-database/postgres';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { stateSchema } from '@opencrane/budgets-replay/snapshot';
import { budgetResponseSchema, budgetSummarySchema } from '@opencrane/protocol-models-budgets';

import { budgetEditor } from '../../support/budgets/limit-edits.ts';
import { checkBudgetAccess } from '../../support/budgets/command-access.ts';
import {
  ActorId, AccessRole, AssistantKind, SessionFrame, SharedEvent, WorkStatus, HttpMethod,
} from '../../conversations/examples.ts';
import { IntegrationExample } from '../../tools/integrations/support/examples.ts';
import { AdministrationExample } from '../../support/tools/administration/examples.ts';
import {
  config, dbs, nats, app, runner, authorisation, actor, decision, tokens, headers,
  useIntegrationServices, fixture, append,
} from '../../support/tools/administration/installation.ts';

useIntegrationServices();

// The editor reads amounts only. A replay check also needs the work stopped by this ceiling.
const stopFields = stateSchema.pick({ stops: true, stoppedWork: true });
const budgetWithStops = budgetSummarySchema.and(stopFields);
const replayReply = budgetResponseSchema.extend({ budget: budgetWithStops });

/** Read every field returned for a saved or missing spending ceiling. */
async function ceilingReply(id: string)
{
  const response = await ceilingChange(id);
  return messageObjectSchema.parse(response.json());
}

/** Limit spending and provider information to members who can administer it. */
async function restrictsSpendingRead()
{
  for (const [sub, status] of [['oidc-alice', 200], [AdministrationExample.AdminSubject, 200],
    ['oidc-bob', 403], ['oidc-mallory', 403]] as const) {
    const reply = await app.inject({ method: HttpMethod.Read, url: '/api/org/models',
      headers: headers(sub) });
    assert.equal(reply.statusCode, status);
    if (status !== 200)
      continue;
    const summary = expect(messageObjectSchema.parse(reply.json()));
    summary.toMatchObject({ todayCents: 0, monthCents: 0, dailyCeilingCents: 2000,
      ceilingCents: 20000, shortContextTokens: 272000,
      taskRouting: { chat_turn: { model: 'gpt-6.1-sol' }, deep_analysis: { model: 'gpt-6-astra' },
        summary: { model: 'gpt-6-luna' } },
      models: [
        { id: 'gpt-6-astra', default: false }, { id: 'gpt-6.1-sol', default: true },
          { id: 'gpt-6-luna', default: false },
        { id: 'gpt-6-sol' }, { id: 'gpt-5.6-sol' }, { id: 'gpt-5.6-terra' }, { id: 'gpt-5.6-luna' },
        { id: 'gpt-5.5' }, { id: 'gpt-5.5-pro' }, { id: 'gpt-5.4' }, { id: 'gpt-5.4-pro' },
        { id: 'gpt-5-nano', default: false, retired: true, priceTableId: 'openai-2026-10-02-eur95' },
        { id: 'gpt-5-mini', default: false, retired: true, priceTableId: 'openai-2026-10-02-eur95' },
      ] });
  }
  assert.equal((await app.inject({ method: HttpMethod.Read, url: '/api/org/models' })).statusCode, 401);
  assert.equal((await app.inject({ method: HttpMethod.Read, url: '/api/org/models',
    headers: headers('oidc-alice', IntegrationExample.Other) })).statusCode, 403);
}
it('restricts the model and spending read to projected owners and admins', restrictsSpendingRead);

/** Check the outcome when the authorisation service trails saved changes. */
async function retriesBudgetDuringIamLag()
{
  const changed = fixture(SharedEvent.MemberRoleChanged, 'member-alice', {
    memberId: ActorId.Alice, previousRole: AccessRole.Owner, newRole: AccessRole.Admin, changedBy: 'amina',
  });
  await append(changed);
  const payload = { commandId: 'budget-iam-pending', expectedSequence: actor.state.sequence,
    scope: AdministrationExample.Global, ceilingCents: 30000 };
  const requestHeaders = { ...headers('oidc-alice'),
    origin: new URL(config.redirectUri).origin };
  const options = { method: HttpMethod.Write, url: '/api/org/models',
    headers: requestHeaders, payload };
  const before = await nats.store.head(AdministrationExample.BudgetStream);
  assert.equal((await app.inject(options)).statusCode, 503);
  assert.equal(await nats.store.head(AdministrationExample.BudgetStream), before);
  await authorisation.handler.handle(changed, pgDb(dbs.queue));
  assert.equal((await app.inject(options)).statusCode, 200);
}
it('budget commands are retryable while a current role waits for its IAM receipt',
  retriesBudgetDuringIamLag);

/** Check ceiling edits, spent amounts and unresolved calls together. */
async function checkBudgetChanges()
{
  const group = fixture(IntegrationExample.TeamCreated, 'team-sales', {
    teamId: 'sales', name: 'Sales', createdBy: ActorId.Alice,
  });
  await append(group);
  const shared = fixture(SharedEvent.AssistantCreated, 'assistant-shared-sales', {
    assistantId: 'shared-sales', ownerId: 'sales', kind: AssistantKind.Team, payingGroupId: 'sales',
  });
  await append(shared);
  const budget = budgetEditor(app, config, actor);
  const payload = await budget.checkLimits();
  const before = actor.state;
  await runner.rebuild(budgets);
  const replayed = await readBudget(pgDb(dbs.queue), AdministrationExample.Silo);
  assert.deepEqual(replayed, before);
  await budget.checkReplayAndRace(payload);
  await checkBudgetAccess(decision.commandUrl, tokens, payload);
  const eventHead = await nats.store.head();
  const revocation = fixture(SharedEvent.MemberRoleChanged, 'member-alice', {
    memberId: ActorId.Alice, previousRole: AccessRole.Owner, newRole: AccessRole.Member, changedBy: 'amina',
  });
  await append(revocation);
  await budget.checkRevocation(payload);
  assert.equal(await nats.store.head(), eventHead + 1);
}
it('lets Owner and Admin configure the one budget actor, refuses others and replays every ceiling',
  checkBudgetChanges);

/** Verify permission again once the full spending history has loaded. */
async function checksAccessAfterBudgetHistory(change: string)
{
  const read = nats.store.readStream.bind(nats.store);
  let delayed = false;

  /** Delay the history read and apply the chosen permission change. */
  async function* slowHistory(...args: Parameters<typeof read>)
  {
    if (args[0] === AdministrationExample.BudgetStream && !delayed) {
      delayed = true;
      await delay(2100);
      if (change === AdministrationExample.Membership) {
        await append(fixture(SharedEvent.MemberRoleChanged, AdministrationExample.AdminStream, {
          memberId: 'amina', previousRole: AccessRole.Admin, newRole: AccessRole.Member,
            changedBy: ActorId.Alice,
        }));
      }
      if (change === AdministrationExample.Chat) {
        await append(fixture(SharedEvent.MessagePosted, 'conversation-unrelated', {
          conversationId: 'unrelated', utterance: 'private-canary',
        }));
      }
    }
    yield* read(...args);
  }
  nats.store.readStream = slowHistory;
  const before = await nats.store.head(AdministrationExample.BudgetStream);
  try {
    const reply = await saveCeiling(`slow-${change}`, 30000);
    assert.equal(reply.statusCode, change === AdministrationExample.Membership ? 403 : 200);
    if (change === AdministrationExample.Membership)
      assert.equal(await nats.store.head(AdministrationExample.BudgetStream), before);
  } finally {
    nats.store.readStream = read;
  }
}
it.each([AdministrationExample.Membership, AdministrationExample.Chat, IntegrationExample.NoAccount])(
  'loads slow budget history before the write access check with %s changes',
  checksAccessAfterBudgetHistory);

/** Show the saved stop after rebuilding the budget projection. */
async function readsConfiguredBudgetStop()
{
  const url = '/api/org/models';
  const payload = { commandId: 'zero-budget', expectedSequence: actor.state.sequence,
    scope: AdministrationExample.Global, ceilingCents: 0 };
  const requestHeaders = { ...headers('oidc-alice'),
    origin: new URL(config.redirectUri).origin };
  const before = await nats.store.head();
  const response = await app.inject({ method: HttpMethod.Write, url, headers: requestHeaders, payload });
  assert.equal(response.statusCode, 200);
  assert.equal(await nats.store.head(AdministrationExample.BudgetStream), before + 1);
  const refusedCall = { model: 'gpt-6-luna', priceTableId,
    computerId: 'computer', assistantId: 'personal-alice', requesterId: ActorId.Alice,
    conversationId: 'conversation', turnId: SessionFrame.Refused, threadId: 'thread',
    payingGroupId: 'installation-default', contextDigest: '0'.repeat(64) };
  const refused = expect(actor.beginCall(refusedCall));
  await refused.rejects.toThrow('spending cap');
  assert.equal(await nats.store.head(AdministrationExample.BudgetStream), before + 2);
  await runner.rebuild(budgets);
  const read = await app.inject({ url, headers: headers(AdministrationExample.AdminSubject) });
  const jsonCheck = expect(replayReply.parse(read.json()));
  jsonCheck.toMatchObject({ budget: { stops: [ { reasons: [ {
    scope: AdministrationExample.Global, kind: AdministrationExample.Monthly,
      reason: AdministrationExample.ZeroCeiling, ceilingCents: 0,
  } ] } ], stoppedWork: [{ conversationId: 'conversation', turnId: SessionFrame.Refused,
    stopId: actor.state.stops[0]!.id }] } });
  assert.equal((await app.inject({ url, headers: headers('oidc-bob') })).statusCode, 403);
  const readBudgetCheck = expect(await readBudget(pgDb(dbs.queue), AdministrationExample.Silo));
  readBudgetCheck.toEqual(actor.state);
}
it('returns saved zero-ceiling stops to admins after budget replay', readsConfiguredBudgetStop);

/** Submit the chosen ceiling as the original administrator. */
function saveCeiling(commandId: string, ceilingCents: number,
  sub: string = AdministrationExample.AdminSubject,
  expectedSequence = actor.state.sequence)
{
  const payload = { commandId, expectedSequence, scope: AdministrationExample.Global, ceilingCents };
  const requestHeaders = { ...headers(sub), origin: new URL(config.redirectUri).origin };
  return app.inject({ method: HttpMethod.Write, url: '/api/org/models', headers: requestHeaders, payload });
}

/** Read the receipt through the signed session of the selected member. */
function ceilingChange(commandId: string, sub: string = AdministrationExample.AdminSubject,
  org: string = IntegrationExample.Organisation)
{
  const url = `/api/org/models/changes/${commandId}`;
  return app.inject({ url, headers: headers(sub, org) });
}

/** Verify the first receipt survives another edit, a reservation and replay. */
async function recoversOriginalCeiling()
{
  const fetchResponse = globalThis.fetch;

  /** Allow a change through while dropping the first response received by the caller. */
  async function loseResponse(...args: Parameters<typeof fetchResponse>)
  {
    const response = await fetchResponse(...args);
    if (typeof args[0] === 'string' && args[0].endsWith('/budgets')) {
      throw new Error('Reply lost');
    }
    return response;
  }
  const intercepted = vi.spyOn(globalThis, 'fetch');
  intercepted.mockImplementation(loseResponse);
  try {
    assert.equal((await saveCeiling('first-ceiling', 30000)).statusCode, 503);
  } finally {
    intercepted.mockRestore();
  }
  const originalPosition = await nats.store.head(AdministrationExample.BudgetStream);
  const originalRows = await history(nats.store, AdministrationExample.BudgetStream,
    AdministrationExample.Silo);
  const recordedTime = originalRows.at(-1)!.event.time;
  const call = { model: 'gpt-6-luna', priceTableId, computerId: 'computer',
    assistantId: 'personal-alice', requesterId: ActorId.Alice, conversationId: 'private',
    turnId: SessionFrame.Turn, threadId: 'thread', payingGroupId: 'installation-default',
    contextDigest: '0'.repeat(64) };
  await actor.beginCall(call);
  assert.equal((await saveCeiling('second-ceiling', 0)).statusCode, 200);
  const before = await nats.store.head();
  const recovered = await ceilingChange('first-ceiling');
  assert.equal(recovered.statusCode, 200);
  assert.equal(recovered.headers['cache-control'], 'no-store');
  const jsonCheck = expect(messageObjectSchema.parse(recovered.json()));
  jsonCheck.toEqual({ status: WorkStatus.Appended, receipt: {
    commandId: 'first-ceiling', eventId: 'first-ceiling', sequence: originalPosition,
    time: recordedTime, scope: AdministrationExample.Global, ceilingCents: 30000, setBy: 'amina',
    stop: { status: AdministrationExample.NotRecorded },
  } });
  const retry = await saveCeiling('first-ceiling', 30000, AdministrationExample.AdminSubject, 0);
  const repeatedReceipt = expect(messageObjectSchema.parse(retry.json()));
  repeatedReceipt.toMatchObject(messageObjectSchema.parse(recovered.json()));
  const stopped = await ceilingChange('second-ceiling');
  const stoppedResult = expect(messageObjectSchema.parse(stopped.json()));
  stoppedResult.toMatchObject({ receipt: { ceilingCents: 0,
    stop: { status: AdministrationExample.Stopping, stopId: 'second-ceiling' } } });
  await runner.rebuild(budgets);
  const responseCheck = expect(await ceilingReply('first-ceiling'));
  responseCheck.toEqual(messageObjectSchema.parse(recovered.json()));
  const missingReceipt = expect(await ceilingReply('missing'));
  missingReceipt.toEqual({ status: IntegrationExample.Unconfirmed });
  assert.equal(await nats.store.head(), before);
}
it('recovers the original ceiling reply after a reservation, another edit and replay',
  recoversOriginalCeiling);

/** Keep a previous caller’s receipt private when their role changes. */
async function restrictsCeilingReceipt()
{
  assert.equal((await saveCeiling('private-ceiling', 31415)).statusCode, 200);
  const changed = fixture(SharedEvent.MemberRoleChanged, AdministrationExample.AdminStream, {
    memberId: 'amina', previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: ActorId.Alice,
  });
  await append(changed);
  await authorisation.handler.handle(changed, pgDb(dbs.queue));
  const responseCheck = expect(await ceilingReply('private-ceiling'));
  responseCheck.toEqual({
    status: WorkStatus.Appended, commandId: 'private-ceiling',
  });
  for (const sub of ['oidc-bob', 'oidc-mallory']) {
    const refused = await ceilingChange('private-ceiling', sub);
    assert.equal(refused.statusCode, 403);
    const bodyCheck = expect(refused.body);
    bodyCheck.not.toContain('31415');
  }
  assert.equal((await ceilingChange('private-ceiling', AdministrationExample.AdminSubject,
    IntegrationExample.Other)).statusCode, 403);
  await append(fixture(IntegrationExample.MemberRemoved, AdministrationExample.AdminStream, {
    memberId: 'amina', removedBy: ActorId.Alice,
  }));
  assert.equal((await ceilingChange('private-ceiling')).statusCode, 403);
}
it('shows only the active original caller a minimal receipt after demotion',
  restrictsCeilingReceipt);

/** Deny a receipt when the authorisation service refuses access. */
async function refusesCeilingReceiptWithoutCurrentAdminPermission()
{
  await saveCeiling('admin-permission-ceiling', 31415);
  const roleChange = fixture(SharedEvent.MemberRoleChanged, AdministrationExample.AdminStream, {
    memberId: 'amina', previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: ActorId.Alice,
  });
  await authorisation.handler.handle(roleChange, pgDb(dbs.queue));
  const memberPermission = expect(await authorisation.check('amina', AccessRole.Member));
  memberPermission.toMatchObject({ allowed: true });
  const adminPermission = expect(await authorisation.check('amina', AccessRole.Admin));
  adminPermission.toMatchObject({ allowed: false });

  const refused = await ceilingChange('admin-permission-ceiling');
  assert.equal(refused.statusCode, 403);
  const bodyCheck = expect(refused.body);
  bodyCheck.not.toContain('31415');
}
it('refuses a ceiling receipt when OpenFGA denies admin access',
  refusesCeilingReceiptWithoutCurrentAdminPermission);

/** Hide the ceiling when the authorisation service cannot confirm access. */
async function refusesCeilingReceiptWhenAdminCheckIsUnavailable()
{
  await saveCeiling('unavailable-admin-ceiling', 27182);
  const check = authorisation.check.bind(authorisation);
  /** Simulate a failed check only for the administration permission. */
  async function failAdmin(...args: Parameters<typeof check>): ReturnType<typeof check>
  {
    const [memberId, permission] = args;
    if (permission === AccessRole.Admin) {
      return { allowed: false, status: IntegrationExample.Unavailable,
        error: new Error('OpenFGA unavailable') };
    }
    return check(memberId, permission);
  }
  const unavailable = vi.spyOn(authorisation, 'check');
  unavailable.mockImplementation(failAdmin);
  try {
    const refused = await ceilingChange('unavailable-admin-ceiling');
    assert.equal(refused.statusCode, 503);
    const bodyCheck = expect(refused.body);
    bodyCheck.not.toContain('27182');
  } finally {
    unavailable.mockRestore();
  }
}
it('refuses a ceiling receipt when the OpenFGA admin check is unavailable',
  refusesCeilingReceiptWhenAdminCheckIsUnavailable);

/** Check the caller’s current access after loading the receipt. */
async function readsCeilingAfterHistory(change: string)
{
  await saveCeiling('read-ceiling', 30000);
  const read = nats.store.readStream.bind(nats.store);

  /** Change the reader’s access while the budget history is in flight. */
  async function* changedHistory(...args: Parameters<typeof read>)
  {
    if (args[0] === AdministrationExample.BudgetStream) {
      const deadline = args[2];
      const accessCheckLimitMs = 2_000;
      assert.ok(deadline && deadline > performance.now() + accessCheckLimitMs);
      if (change === IntegrationExample.Unavailable)
        throw new Error('private-error-canary');
      if (change === AdministrationExample.Lagging)
        return;
      await delay(2100);
      if (change === IntegrationExample.Removed) {
        await append(fixture(IntegrationExample.MemberRemoved, AdministrationExample.AdminStream, {
          memberId: 'amina', removedBy: ActorId.Alice,
        }));
      }
      if (change === AdministrationExample.Chat) {
        await append(fixture(SharedEvent.MessagePosted, 'conversation-unrelated', {
          conversationId: 'unrelated', utterance: 'private-canary',
        }));
      }
    }
    yield* read(...args);
  }
  nats.store.readStream = changedHistory;
  const before = await nats.store.head(AdministrationExample.BudgetStream);
  try {
    const response = await ceilingChange('read-ceiling');
    assert.equal(response.statusCode, change === IntegrationExample.Removed ? 403 : 200);
    if (change === IntegrationExample.Unavailable || change === AdministrationExample.Lagging) {
      const jsonCheck = expect(messageObjectSchema.parse(response.json()));
      jsonCheck.toEqual({ status: IntegrationExample.Unconfirmed });
    }
    if (change === AdministrationExample.Chat) {
      const jsonCheck = expect(messageObjectSchema.parse(response.json()));
      jsonCheck.toMatchObject({ receipt: { ceilingCents: 30000 } });
    }
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('private-');
    assert.equal(await nats.store.head(AdministrationExample.BudgetStream), before);
  } finally {
    nats.store.readStream = read;
  }
}
it.each([IntegrationExample.Removed, AdministrationExample.Chat, IntegrationExample.Unavailable,
  AdministrationExample.Lagging])(
  'checks ceiling receipt access after history with %s history', readsCeilingAfterHistory);

/** Reject a change based on a balance that a pending reservation has altered. */
async function conflictsOnBudgetChurn()
{
  const expectedSequence = actor.state.sequence;
  const first = saveCeiling('concurrent-first', 30000, AdministrationExample.AdminSubject, expectedSequence);
  const second = saveCeiling('concurrent-second', 40000, 'oidc-alice', expectedSequence);
  const replies = await Promise.all([first, second]);

  /** Request the latest discovery outcome for this registration. */
  function status(response: (typeof replies)[number])
  {
    return response.statusCode;
  }
  const statuses = replies.map(status);
  statuses.sort();
  const statusesCheck = expect(statuses);
  statusesCheck.toEqual([200, 409]);
  const rows = await history(nats.store, AdministrationExample.BudgetStream, AdministrationExample.Silo);
  assert.equal(rows.length, 3);
  const call = { model: 'gpt-6-luna', priceTableId, computerId: 'computer',
    assistantId: 'personal-alice', requesterId: ActorId.Alice, conversationId: 'private',
    turnId: SessionFrame.Turn, threadId: 'thread', payingGroupId: 'installation-default',
    contextDigest: '0'.repeat(64) };
  const beforeReservation = actor.state.sequence;
  await actor.beginCall(call);
  const conflict = await saveCeiling('after-reservation', 40000, AdministrationExample.AdminSubject,
    beforeReservation);
  assert.equal(conflict.statusCode, 409);
  const jsonCheck = expect(messageObjectSchema.parse(conflict.json()));
  jsonCheck.toMatchObject({ status: IntegrationExample.Conflict });
  const responseCheck = expect(await ceilingReply('after-reservation'));
  responseCheck.toEqual({ status: IntegrationExample.Unconfirmed });
}
it('keeps one conditional append for competing edits and conflicts on reservation churn',
  conflictsOnBudgetChurn);

/** Set the spending limit for the installation’s default payer. */
async function editsInstallationDefault(ceilingCents: number)
{
  assert.equal(await nats.store.head('team-installation-default'), 0);
  const payload = { commandId: 'startup-edit', expectedSequence: actor.state.sequence,
    scope: AdministrationExample.Global, ceilingCents, dailyCeilingCents: 1200,
    defaultPayingGroupId: 'installation-default' };
  const requestHeaders = { ...headers(AdministrationExample.AdminSubject),
    origin: new URL(config.redirectUri).origin };
  const response = await app.inject({ method: HttpMethod.Write, url: '/api/org/models',
    headers: requestHeaders, payload });
  assert.equal(response.statusCode, 200);
  const jsonCheck = expect(messageObjectSchema.parse(response.json()));
  jsonCheck.toMatchObject({ budget: { ceilingCents,
    dailyCeilingCents: 1200, defaultPayingGroupId: 'installation-default' } });
  assert.equal(await nats.store.head('team-installation-default'), 0);
}
it.each([30000, 0])('saves a global ceiling of %s from actual installation startup',
  editsInstallationDefault);

/** Verify the saved default payer ceiling after a rebuild. */
async function restoresInstallationPayerCeiling()
{
  assert.equal(await nats.store.head('team-installation-default'), 0);
  const requestHeaders = { ...headers(AdministrationExample.AdminSubject),
    origin: new URL(config.redirectUri).origin };
  for (const ceilingCents of [20000, 0, 20000]) {
    const payload = { commandId: `payer-${actor.state.sequence}`,
      expectedSequence: actor.state.sequence, scope: AdministrationExample.PayingGroup,
      scopeId: 'installation-default', ceilingCents };
    const request = { method: HttpMethod.Write, url: '/api/org/models',
      headers: requestHeaders, payload };
    const response = await app.inject(request);
    assert.equal(response.statusCode, 200);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toMatchObject({ budget: {
      defaultPayingGroupId: 'installation-default',
      ceilings: [{ scope: AdministrationExample.PayingGroup, scopeId: 'installation-default',
        ceilingCents }],
    } });
  }
  assert.equal(await nats.store.head('team-installation-default'), 0);
}
it('sets, stops and restores the saved installation payer ceiling',
  restoresInstallationPayerCeiling);

const invalidSpendingChoices = ['group', AssistantKind.Personal, IntegrationExample.Inactive,
  AdministrationExample.Payer] as const;

/** Keep the existing limit when a requested payer is unavailable. */
async function refusesSpendingChoice(choice: typeof invalidSpendingChoices[number])
{
  if (choice === IntegrationExample.Inactive) {
    await append(fixture(SharedEvent.AssistantCreated, 'assistant-inactive', {
      assistantId: IntegrationExample.Inactive, ownerId: 'sales', kind: AssistantKind.Team,
        payingGroupId: 'sales',
    }));
    await append(fixture(IntegrationExample.AssistantChanged, 'assistant-inactive', {
      assistantId: IntegrationExample.Inactive, changedBy: ActorId.Alice, active: false,
        changedFields: ['active'],
    }));
  }
  let selection: Record<string, string> = { scope: AdministrationExample.PayingGroup,
    scopeId: 'unknown-group' };
  if (choice === AssistantKind.Personal)
    selection = { scope: IntegrationExample.Assistant, scopeId: 'personal-alice' };
  if (choice === IntegrationExample.Inactive)
    selection = { scope: IntegrationExample.Assistant, scopeId: IntegrationExample.Inactive };
  if (choice === AdministrationExample.Payer) {
    selection = { scope: AdministrationExample.Global, defaultPayingGroupId: 'unknown-payer' };
  }
  const before = await nats.store.head(AdministrationExample.BudgetStream);
  const payload = { ...selection, commandId: 'invalid-choice',
    expectedSequence: actor.state.sequence, ceilingCents: 45000 };
  const requestHeaders = { ...headers(AdministrationExample.AdminSubject),
    origin: new URL(config.redirectUri).origin };
  const request = { method: HttpMethod.Write, url: '/api/org/models',
    headers: requestHeaders, payload };
  const response = await app.inject(request);
  assert.equal(response.statusCode, 422);
  const jsonCheck = expect(messageObjectSchema.parse(response.json()));
  jsonCheck.toEqual({ status: SessionFrame.Refused, reason: AdministrationExample.ChoiceUnavailable });
  assert.equal(await nats.store.head(AdministrationExample.BudgetStream), before);
  assert.equal(actor.state.defaultPayingGroupId, 'installation-default');
  await append(fixture(SharedEvent.MemberRoleChanged, AdministrationExample.AdminStream, {
    memberId: 'amina', previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: ActorId.Alice,
  }));
  assert.equal((await app.inject(request)).statusCode, 403);
  assert.equal(await nats.store.head(AdministrationExample.BudgetStream), before);
}
it.each(invalidSpendingChoices)('returns a fixed correctable refusal for an invalid %s',
  refusesSpendingChoice);

/** Reject a stale edit after the installation switches to a different payer. */
async function refusesReplacedInstallationPayer(scope: typeof AdministrationExample.Global | typeof AdministrationExample.PayingGroup)
{
  const group = fixture(IntegrationExample.TeamCreated, 'team-sales', {
    teamId: 'sales', name: 'Sales', createdBy: ActorId.Alice,
  });
  await append(group);
  assert.equal(actor.state.defaultPayingGroupId, 'installation-default');
  const requestHeaders = { ...headers(AdministrationExample.AdminSubject),
    origin: new URL(config.redirectUri).origin };
  const replacement = { commandId: 'replace-installation', expectedSequence: actor.state.sequence,
    scope: AdministrationExample.Global, defaultPayingGroupId: 'sales', ceilingCents: 20000 };
  const replaceRequest = { method: HttpMethod.Write, url: '/api/org/models',
    headers: requestHeaders, payload: replacement };
  const replaced = await app.inject(replaceRequest);
  assert.equal(replaced.statusCode, 200);
  const jsonCheck = expect(messageObjectSchema.parse(replaced.json()));
  jsonCheck.toMatchObject({ budget: { defaultPayingGroupId: 'sales' } });
  const before = await nats.store.head(AdministrationExample.BudgetStream);
  let choice: Record<string, string> = { scope, defaultPayingGroupId: 'installation-default' };
  if (scope === AdministrationExample.PayingGroup) {
    choice = { scope, scopeId: 'installation-default' };
  }
  const payload = { commandId: 'obsolete-installation', expectedSequence: before,
    ...choice, ceilingCents: 0 };
  const request = { method: HttpMethod.Write, url: '/api/org/models',
    headers: requestHeaders, payload };
  const response = await app.inject(request);
  assert.equal(response.statusCode, 422);
  const selectionRefusal = expect(messageObjectSchema.parse(response.json()));
  selectionRefusal.toEqual({ status: SessionFrame.Refused, reason: AdministrationExample.ChoiceUnavailable });
  assert.equal(await nats.store.head(AdministrationExample.BudgetStream), before);
  assert.equal(actor.state.defaultPayingGroupId, 'sales');
  assert.equal(actor.state.ceilingCents, 20000);
  const ceilingsCheck = expect(actor.state.ceilings);
  ceilingsCheck.toEqual([]);
}
it.each([AdministrationExample.Global, AdministrationExample.PayingGroup] as const)(
  'returns a fixed refusal for a replaced installation payer with a %s ceiling',
  refusesReplacedInstallationPayer);
