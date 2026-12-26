/** @file Check whether the member can approve one exact tool call before Server forwards it. */

import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { buffer } from 'node:stream/consumers';
import { z } from 'zod';
import { expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256Hex } from '@opencrane/events-digest';
import { substituteStoredContent } from '@opencrane/event-store/testing';
import { auditTrail, readAudit } from '@opencrane/projections/audit';
import { readApproval, decideApproval } from '@opencrane/models/approvals';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { grantStream } from '@opencrane/authz/members';
import { catalogueEvidence, toolEvidence } from '@opencrane/models/testing';
import { messageObjectSchema } from '@opencrane/protocol-json';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import { approvalFixture } from '../../../support/approvals/approval-fixture.ts';
import { checkBrowserApprovals } from '../../../support/approvals/approval-browser.ts';
import type { ApprovalFixture } from '../../../support/approvals/approval-fixture.types.ts';
import {
  AccessRole, ActorId, AssistantKind, SharedEvent, MessageField,
  HttpMethod,
} from '../../../conversations/examples.ts';
import {
  computerSubject, controlRequested, TakeoverRecord,
} from '../../../computers/control/examples.ts';
import {
  ApprovalEvent, ApprovalState, RefusalCase, Cancellation, ReviewCheck, participant,
  permissionRead, browserEnabled, approvalTimeoutMs, browserTimeoutMs, expiredAccessMs,
  approvalRequired, allowCall, approvalUsed, useDescription, turnError, toolRegistry,
  changedReview, conversationStream, otherConversationStream, turnId, budgetStream,
  operatorControl, stopRequested, conversationClosed, settingsChanged,
} from './examples.ts';

/** Confirm that the published tool matches its saved review. */
async function exactReviewFixture()
{
  const setup = await approvalFixture();
  try {
    const rows = await history(setup.nats.store, 'mcp-fixture', 'test');

    /** Find the recorded version used to admit the tool. */
    function isExactReview(row: (typeof rows)[number])
    {
      return row.event.type === ApprovalEvent.Reviewed;
    }
    const reviews = rows.filter(isExactReview);
    assert.equal(reviews.length, 1);
    const policy = await readToolPolicy(setup.nats.store, 'test', 'fixture');
    const policyCheck = expect(policy);
    policyCheck.toMatchObject({ published: true,
      tools: [{ name: 'write', reviewed: true, mode: approvalRequired, costCents: 0 }] });
    const response = await setup.call();
    const textCheck = expect(response.text);
    textCheck.toContain('approvalId');
    assert.equal((await setup.read()).cards.length, 1);
  } finally {
    await setup.close();
  }
}

it('starts approval tests with an exact saved review and a published Ask tool', exactReviewFixture);

const catalogueValidityMs = 300_000;
const afterApprovalExpiryMs = 86_400_001;
const checkOutcomes = [ReviewCheck.Unchanged, ReviewCheck.Failed, ReviewCheck.Changed] as const;

/** Recheck the approval when the saved catalogue changes during renewal. */
async function checksApprovalAfterRenewal(outcome: typeof checkOutcomes[number])
{
  const setup = await approvalFixture();
  try {
    const responseCheck = expect((await setup.call()).text);
    responseCheck.toContain('approvalId');
    const session = setup.headers();
    const { cards, csrf } = await setup.read(session);
    const approvalId = cards[0]!.approvalId;
    const before = await readToolPolicy(setup.nats.store, 'test', 'fixture');
    let snapshot = before.catalogue!;
    const checkedAt = new Date().toISOString();
    const expiry = new Date(Date.parse(checkedAt) + catalogueValidityMs);
    const expiresAt = expiry.toISOString();
    if (outcome === ReviewCheck.Failed) {
      const failure = { serverId: 'fixture', outcome, checkedAt, reason: ReviewCheck.TimedOut };
      await setup.append('mcp-fixture', 'mcp.catalogue_checked', failure);
    }
    if (outcome === ReviewCheck.Changed) {
      const added = toolEvidence({ name: 'another', reviewed: false, costCents: 0 });
      const evidence = catalogueEvidence([...snapshot.tools!, added]);
      snapshot = { ...snapshot, ...evidence };
      const change = { serverId: 'fixture', previousSchemaDigest: before.catalogue!.schemaDigest,
        newSchemaDigest: snapshot.schemaDigest, catalogue: snapshot };
      await setup.append('mcp-fixture', 'mcp.tools_changed', change);
      const publication = { serverId: 'fixture', publishedBy: 'alice' };
      await setup.append('mcp-fixture', 'mcp.server_published', publication);
    }
    const renewal = { serverId: 'fixture', outcome: ReviewCheck.Unchanged, checkedAt, expiresAt,
      schemaDigest: snapshot.schemaDigest };
    await setup.append('mcp-fixture', 'mcp.catalogue_checked', renewal);
    // Leave the approval unread during failure and recovery, as when its worker is stopped.
    await setup.restart();
    const decision = { method: HttpMethod.Write, url: '/api/conversations/conversation/approvals',
      headers: { ...session, 'x-csrf-token': csrf },
      payload: { approvalId, decision: ApprovalState.Approved } };
    const response = await setup.app.inject(decision);
    if (outcome === ReviewCheck.Unchanged) {
      assert.equal(response.statusCode, 200, response.body);
      assert.equal((await setup.call()).status, 200);
      assert.equal(setup.received(), 1);
    } else {
      assert.equal(response.statusCode, 409, response.body);
      const current = await readApproval(setup.nats.store, 'test', approvalId);
      assert.equal(current.state, ApprovalState.Cancelled);
      const cancelReason = outcome === ReviewCheck.Changed ? Cancellation.Schema : Cancellation.Policy;
      const currentCheck = expect(current);
      currentCheck.toHaveProperty('cancelReason', cancelReason);
      const rows = await history(setup.nats.store, `approval-${approvalId}`, 'test');
      assert.equal(rows.at(-1)?.event.type, ApprovalEvent.Cancelled);
      const headers = { 'x-opencrane-approval-id': approvalId };
      assert.equal((await setup.call(undefined, headers)).status, 403);
      assert.equal(setup.received(), 0);
    }
  } finally {
    await setup.close();
  }
}

it.each(checkOutcomes)('checks waiting approval after %s and renewal',
  checksApprovalAfterRenewal);

/** Check one recorded use, its audit link and the absence of private arguments. */
async function checkSingleUseAudit(setup: ApprovalFixture, approvalId: string)
{
  const events: EventEnvelope[] = [];
  for await (const row of setup.nats.store.subscribe()) {
    events.push(row.event);
    if (row.sequence === await setup.nats.store.head())
      break;
  }

  /** Find the tool review shown to the member. */
  function isRequest(event: EventEnvelope)
  {
    return event.type === ApprovalEvent.Requested;
  }
  const request = events.find(isRequest);
  const reviewText = z.object({ review: z.string() });
  const review = reviewText.parse(request?.data);
  const reviewCheck = expect(review.review);
  reviewCheck.toContain('hello');

  /** Count every recorded use of the approved call. */
  function isUse(event: EventEnvelope)
  {
    return event.type === ApprovalEvent.Used;
  }
  const uses = events.filter(isUse);
  assert.equal(uses.length, 1);
  const savedUse = z.object({ permitId: z.string() });
  const used = savedUse.parse(uses[0]?.data);
  const decision = (await history(setup.nats.store, `decision-${used.permitId}`, 'test'))[0]!;
  const eventCheck = expect(decision.event);
  eventCheck.toMatchObject({ correlation: { approval: approvalId },
    data: { requestId: used.permitId, permitId: used.permitId, callId: 'approval-call',
      outcome: allowCall, reason: approvalUsed } });
  await setup.runner.initialise(auditTrail);
  await setup.runner.run(auditTrail);
  const audit = await readAudit(setup.db, 'test', { requestId: used.permitId });
  assert.equal(audit.rows.length, 1);
  const auditRow = expect(audit.rows[0]);
  auditRow.toMatchObject({ decision: allowCall, outcome: ApprovalState.Unknown });
  const recordsCheck = expect(audit.rows[0]!.records);
  recordsCheck.toEqual(expect.arrayContaining([
    expect.objectContaining({ type: ApprovalEvent.Requested }),
      expect.objectContaining({ type: ApprovalEvent.Decided }),
    expect.objectContaining({ type: ApprovalEvent.Used }),
      expect.objectContaining({ type: ApprovalEvent.Recorded, reason: useDescription }),
  ]));
  const stringifyCheck = expect(JSON.stringify(audit));
  stringifyCheck.not.toContain('hello');
  await setup.runner.rebuild(auditTrail);
  const readAuditCheck = expect(await readAudit(setup.db, 'test', { requestId: used.permitId }));
  readAuditCheck.toEqual(audit);
  assert.equal(setup.received(), 1);
}

/** Keep one approval and one upstream call across retries and a restart. */
async function oneUseAcrossTabs()
{
  const setup = await approvalFixture();
  try {
    const responseCheck = expect((await setup.call()).text);
    responseCheck.toContain('approvalId');
    assert.equal((await setup.call()).status, 403);
    const { cards } = await setup.read();
    assert.equal(cards[0]?.turnId, turnId);
    assert.equal(cards.length, 1);
    const responseCheckAgain = expect(cards[0]);
    responseCheckAgain.toMatchObject({ state: ApprovalState.Requested, canDecide: true,
      review: { target: '9007199254740993',
      data: '{"amount":1.00e2,"note":"hello","order":9007199254740993}',
        destination: 'https://fixture.example.test' } });
    const race = await Promise.all([setup.decide(), setup.decide()]);

    /** Compare the HTTP results without relying on which request won the race. */
    function statusCode(response: typeof race[number])
    {
      return response.statusCode;
    }
    const decisionCodes = race.map(statusCode);
    decisionCodes.sort();
    assert.deepEqual(decisionCodes, [200, 409]);
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Approved);
    const expired = await setup.sign(setup.t, 'decision-service', -1);
    assert.equal((await setup.call(undefined, { 'x-turn-token': expired })).status, 403);
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Approved);
    const renewed = await setup.issue();
    const retry = await Promise.all([setup.call(undefined, renewed), setup.call(undefined, renewed)]);
    const statuses: number[] = [];
    for (const response of retry) {
      statuses.push(response.status);
    }
    statuses.sort();
    // The loser may fail closed on unavailable authority; single use is the invariant.
    assert.equal(statuses[0], 200);
    const refusalCodes = expect([403, 503]);
    refusalCodes.toContain(statuses[1]);
    assert.equal(setup.received(), 1);
    assert.equal(setup.upstreamBody(), setup.body());
    await setup.restart();
    assert.equal((await setup.call()).status, 403);
    assert.equal(setup.received(), 1);
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Uncertain);
    await checkSingleUseAudit(setup, cards[0].approvalId);
  } finally {
    await setup.close();
  }
}

it('opens one readable Ask card and forwards approved lossless bytes once across tabs, retries and restart',
  oneUseAcrossTabs, approvalTimeoutMs);

/** Refuse to forward if a message arrives while recording the decision. */
async function refusesMessageDuringAllowAudit()
{
  const fixture = await approvalFixture();
  try {
    await fixture.call();
    assert.equal((await fixture.decide()).statusCode, 200);
    const append = fixture.nats.store.append.bind(fixture.nats.store);
    const encrypted = { utterance: 'Withdraw this request' };
    const message = {
      conversationId: 'conversation', authorId: 'alice', authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted,
    };
    const allowAudit = z.object({
      type: z.literal(ApprovalEvent.Recorded), data: z.object({ outcome: z.literal(allowCall) }),
    });
    let changed = false;

    /** Save a newer message before the approval audit can finish. */
    async function appendAfterMessage(command: Parameters<typeof append>[0])
    {
      const parsedAudit = allowAudit.safeParse(command.event);
      if (parsedAudit.success && !changed) {
        changed = true;
        await fixture.append(conversationStream, SharedEvent.MessagePosted, message);
      }
      return append(command);
    }
    const auditing = vi.spyOn(fixture.nats.store, 'append');
    auditing.mockImplementation(appendAfterMessage);
    try {
      const response = await fixture.call();
      assert.equal(changed, true);
      assert.ok(response.status >= 400);
      assert.equal(fixture.received(), 0);
    } finally {
      auditing.mockRestore();
    }
  } finally {
    await fixture.close();
  }
}

it('refuses approved work when a message arrives during its allow audit',
  refusesMessageDuringAllowAudit, approvalTimeoutMs);

const turnEnds = [
  [stopRequested, { requestedBy: 'alice' }],
  [SharedEvent.TurnCompleted, {}],
  [SharedEvent.TurnFailed, { reason: turnError }],
] as const;

/** Ignore older turns but close the request when its own turn ends. */
async function closesOnlyBoundTurn(type: string, details: EventPayload)
{
  const setup = await approvalFixture();
  try {
    assert.equal((await setup.call()).status, 403);
    const approvalId = (await setup.read()).cards[0]!.approvalId;

    /** Record the same ending for an older turn and the active one. */
    function closeTurn(boundTurnId: string)
    {
      const data = { conversationId: 'conversation', turnId: boundTurnId, ...details };
      return setup.append(conversationStream, type, data);
    }
    await closeTurn('old-turn');
    const responseCheck = expect((await setup.read()).cards);
    responseCheck.toMatchObject([{ approvalId, state: ApprovalState.Requested, canDecide: true }]);
    assert.equal((await setup.decide()).statusCode, 200);
    await closeTurn('old-turn');
    const responseCheckAgain = expect((await setup.read()).cards);
    responseCheckAgain.toMatchObject([{ approvalId, state: ApprovalState.Approved }]);
    await closeTurn(turnId);
    const cause = type === stopRequested ? Cancellation.Turn : Cancellation.Ended;
    const cancelled = expect((await setup.read()).cards[0]);
    cancelled.toHaveProperty('cancelReason', cause);
    const cancelledCards = expect((await setup.read()).cards);
    cancelledCards.toMatchObject([{ approvalId, state: ApprovalState.Cancelled, canDecide: false }]);
    assert.equal((await setup.call()).status, 403);
    assert.equal(setup.received(), 0);
  } finally {
    await setup.close();
  }
}

it.each(turnEnds)('keeps the current approval after an older turn emits %s, but refuses forwarding when the bound turn closes',
  closesOnlyBoundTurn, approvalTimeoutMs);

const refusalCases = [ApprovalState.Rejected, ApprovalState.Expired, ApprovalState.Cancelled,
  RefusalCase.Review, RefusalCase.Profile, RefusalCase.OtherTurn, RefusalCase.Revoked,
  RefusalCase.NoReceipt, RefusalCase.Access, RefusalCase.Audit, RefusalCase.AuditAccess] as const;

/** Change only the condition under test before the call is forwarded. */
async function changeRequest(setup: ApprovalFixture, reason: typeof refusalCases[number])
{
  if (reason === ApprovalState.Expired)
    setup.advance(afterApprovalExpiryMs);
  if (reason === ApprovalState.Cancelled)
    await setup.append(conversationStream, stopRequested, { conversationId: 'conversation', turnId,
      requestedBy: 'alice' });
  if (reason === RefusalCase.Review)
    await setup.discover(false);
  if (reason === RefusalCase.OtherTurn)
    await setup.append(conversationStream, SharedEvent.TurnStarted, { conversationId: 'conversation',
      turnId: 'another-turn', assistantId: 'assistant' });
  if (reason === RefusalCase.Profile) {
    const tool = toolEvidence({ name: 'write', reviewed: true });
    const catalogue = catalogueEvidence([tool]);
    const data = { serverId: 'fixture', connectionId: 'installed', accountMode: AssistantKind.Personal,
      ...catalogue };
    await setup.append('mcp-fixture', 'mcp.server_discovered', data);
  }
  if (reason === RefusalCase.Revoked)
    await setup.append(grantStream(toolRegistry, 'fixture'), 'grant.revoked',
      { resourceType: toolRegistry, resourceId: 'fixture', granteeId: 'alice', revokedBy: 'alice' });
}

/** Refuse the call without contacting the upstream tool. */
async function refusesBeforeDispatch(reason: typeof refusalCases[number])
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const decision = reason === ApprovalState.Rejected ? ApprovalState.Rejected : ApprovalState.Approved;
    assert.equal((await setup.decide(decision)).statusCode, 200);
    await changeRequest(setup, reason);
    const append = setup.nats.store.append.bind(setup.nats.store);

    const eventName = z.object({ type: z.string() });

    /** Simulate an unavailable audit, changed access or lost append reply. */
    async function interruptDispatch(command: Parameters<typeof append>[0]): ReturnType<typeof append>
    {
      const eventType = eventName.safeParse(command.event);
      const auditing = eventType.data?.type === ApprovalEvent.Recorded;
      if (reason === RefusalCase.Audit && auditing)
        return { status: ApprovalState.Unavailable, cause: new Error('Audit unavailable') };
      const result = await append(command);
      if (reason === RefusalCase.AuditAccess && auditing) {
        await setup.append('assistant-assistant', settingsChanged, { assistantId: 'assistant',
          changedBy: 'alice', changedFields: ['active'], active: false });
      }
      if (eventType.data?.type === ApprovalEvent.Used) {
        if (reason === RefusalCase.NoReceipt)
          throw new Error('Acknowledgement lost after durable append');
        if (reason === RefusalCase.Access)
          await setup.append('assistant-assistant', settingsChanged, { assistantId: 'assistant',
            changedBy: 'alice', changedFields: ['active'], active: false });
      }
      return result;
    }
    const fault = vi.spyOn(setup.nats.store, 'append');
    fault.mockImplementation(interruptDispatch);
    try {
      assert.ok((await setup.call()).status >= 400);
      assert.ok((await setup.call()).status >= 400);
      assert.equal(setup.received(), 0);
    } finally {
      fault.mockRestore();
    }
    const state = (await setup.read()).cards[0]?.state;
    const recordedReasons: Partial<Record<typeof refusalCases[number], string>> = {
      [ApprovalState.Cancelled]: Cancellation.Turn,
      [RefusalCase.Review]: Cancellation.Policy,
      [RefusalCase.Profile]: Cancellation.Profile,
      [RefusalCase.OtherTurn]: Cancellation.NextTurn,
      [RefusalCase.Revoked]: Cancellation.Access,
    };
    if (recordedReasons[reason]) {
      const card = (await setup.read()).cards[0];
      const cardCheck = expect(card);
      cardCheck.toHaveProperty('cancelReason', recordedReasons[reason]);
      const cardCheckAgain = expect(card);
      cardCheckAgain.toHaveProperty('endedAt');
    }
    if (reason === ApprovalState.Rejected)
      assert.equal(state, ApprovalState.Denied);
    if (reason === ApprovalState.Expired)
      assert.equal(state, ApprovalState.Expired);
    const cancelledCases: readonly string[] = [ApprovalState.Cancelled, RefusalCase.Review,
      RefusalCase.Profile, RefusalCase.OtherTurn];
    if (cancelledCases.includes(reason))
      assert.equal(state, ApprovalState.Cancelled);
    const uncertainCases: readonly string[] = [RefusalCase.NoReceipt, RefusalCase.Access,
      RefusalCase.Audit, RefusalCase.AuditAccess];
    if (uncertainCases.includes(reason))
      assert.equal(state, ApprovalState.Uncertain);
  } finally {
    await setup.close();
  }
}

it.each(refusalCases)('refuses %s approval with zero upstream effects',
  refusesBeforeDispatch, approvalTimeoutMs);

/** Require a recent sign-in tied to this approval when policy calls for it. */
async function requiresRecentSession()
{
  const setup = await approvalFixture(true);
  try {
    await setup.call();
    const session = setup.headers();
    const { cards, csrf } = await setup.read(session);
    const approvalId = cards[0]!.approvalId;
    assert.equal((await setup.app.inject({ url: '/api/conversations/conversation/approvals' })).statusCode, 401);
    const wrongOrigin = { ...session, 'x-csrf-token': csrf, origin: 'https://evil.test' };
    const missingOrigin = { cookie: session.cookie, 'x-csrf-token': csrf };
    for (const headers of [session, wrongOrigin, missingOrigin]) {
      assert.equal((await setup.app.inject({ method: HttpMethod.Write,
        url: '/api/conversations/conversation/approvals', headers, payload: { approvalId,
        decision: ApprovalState.Approved } })).statusCode, 403);
    }
    const responseCheck = expect((await setup.read(session)).cards[0]);
    responseCheck.toMatchObject({ state: ApprovalState.Requested });
    assert.equal((await setup.decide(ApprovalState.Approved, setup.headers(),
      { requesterId: 'bob' })).statusCode, 400);
    assert.equal((await setup.decide()).statusCode, 428);
    const now = Math.floor(Date.now() / 1000);
    for (const [age, binding] of [[0, 'b'.repeat(64)], [301, approvalId], [-30, approvalId]] as const) {
      assert.equal((await setup.decide(ApprovalState.Approved, setup.headers('alice', now - age,
        binding))).statusCode, 428);
    }
    const joined = await setup.append('member-bob', SharedEvent.MemberJoined, { memberId: 'bob',
      email: 'bob@example.test', displayName: 'Bob', role: AccessRole.Admin });
    await setup.auth.handler.handle(joined, setup.db);
    const added = await setup.append('participation-conversation', 'participant.added',
      { conversationId: 'conversation', participantId: 'bob', addedBy: 'alice' });
    await setup.auth.handler.handle(added, setup.db);
    const bob = await setup.read(setup.headers('bob'));
    const cardsCheck = expect(bob.cards);
    cardsCheck.toEqual([]);
    const refused = await setup.app.inject({ method: HttpMethod.Write,
      url: '/api/conversations/conversation/approvals',
      headers: { ...setup.headers('bob', now, approvalId), 'x-csrf-token': bob.csrf },
      payload: { approvalId, decision: ApprovalState.Approved } });
    assert.equal(refused.statusCode, 403);
    assert.equal((await setup.decide(ApprovalState.Approved, setup.headers('alice', now,
      approvalId))).statusCode, 200);
    assert.equal((await setup.call()).status, 200);
    assert.equal(setup.received(), 1);
  } finally {
    await setup.close();
  }
}

it('requires the requester session, CSRF and approval-bound recent OIDC evidence only when policy asks',
  requiresRecentSession, approvalTimeoutMs);

/** Reject hidden arguments, duplicate keys and changed number text. */
async function rejectsAmbiguousRequest()
{
  const setup = await approvalFixture();
  try {
    const invalidArguments = ['{"order":1,"note":"ok","amount":0,"hidden":"secret"}',
      '{"order":1,"note":"ok","amount":0,"\\u006eote":"evil"}',
      '{"order":1,"note":{"constructor":1},"amount":0}', '{"order":1,"note":"\\ud800","amount":0}'];
    for (const args of invalidArguments)
      assert.equal((await setup.call(args)).status, 403);
    const originalRequest = setup.body();
    const invalidProtocol = originalRequest.replace('"jsonrpc":"2.0"', '"jsonrpc":2.0');
    const invalidName = originalRequest.replace('"name":"write"', '"name":123');
    for (const raw of [invalidProtocol, invalidName])
      assert.equal((await setup.call(undefined, {}, raw)).status, 403);
    assert.equal((await setup.read()).cards.length, 0);
    await setup.call();
    await setup.decide();
    assert.equal((await setup.call('{"order":9007199254740993,"note":"hello","amount":100}')).status, 403);
    assert.equal(setup.received(), 0);
    assert.equal((await setup.call('{"amount":1.00e2,"note":"hello","order":9007199254740993}')).status, 200);
    assert.equal(setup.received(), 1);
  } finally {
    await setup.close();
  }
}

it('refuses hidden or ambiguous arguments and does not use an approval for changed number text',
  rejectsAmbiguousRequest, approvalTimeoutMs);

it.runIf(process.env['APPROVAL_BROWSER'] === browserEnabled)(
  'sizes every control including step-up at 390px, decides the real gateway card and restores terminal states',
  checkBrowserApprovals, browserTimeoutMs,
);

/** Check access again if it changed while reading the approval. */
async function rejectsChangedAuthority()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    await setup.decide();
    const read = setup.nats.store.readStream.bind(setup.nats.store);
    let changed = false;

    /** Disable the assistant between the approval read and consumption. */
    async function* changeAfterApprovalRead(...args: Parameters<typeof read>)
    {
      yield* read(...args);
      const subject = args[0];
      if (subject.startsWith('approval-') && !changed) {
        changed = true;
        const settings = { assistantId: 'assistant', changedBy: 'alice',
          changedFields: ['active'], active: false };
        await setup.append('assistant-assistant', settingsChanged, settings);
      }
    }
    const race = vi.spyOn(setup.nats.store, 'readStream');
    race.mockImplementation(changeAfterApprovalRead);
    try {
      assert.equal((await setup.call()).status, 403);
    } finally {
      race.mockRestore();
    }
    assert.equal(changed, true);
    assert.equal(setup.received(), 0);
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Approved);
  } finally {
    await setup.close();
  }
}

it('fences changed authority before consumption, leaving no upstream effect or consumed approval',
  rejectsChangedAuthority, approvalTimeoutMs);

/** Refuse a decision and a call if the stored review cannot be read. */
async function rejectsMalformedReview(review: string)
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const headers = setup.headers(), { cards, csrf } = await setup.read(headers);
    const unavailable = substituteStoredContent(setup.nats.store, ApprovalEvent.Requested, { review,
      reviewDigest: sha256Hex(review) });
    try {
      assert.equal((await setup.app.inject({ method: HttpMethod.Write,
        url: '/api/conversations/conversation/approvals', headers: { ...headers,
        'x-csrf-token': csrf }, payload: { approvalId: cards[0]!.approvalId,
        decision: ApprovalState.Approved } })).statusCode, 503);
      assert.equal((await setup.call()).status, 403);
      assert.equal(setup.received(), 0);
    } finally {
      unavailable.mockRestore();
    }
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Requested);
  } finally {
    await setup.close();
  }
}

it.each(['{', '{}'])('refuses decisions and consumption for malformed review %s',
  rejectsMalformedReview, approvalTimeoutMs);

/** Refuse to show or use a review whose content no longer matches its digest. */
async function rejectsChangedReviewDigest()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const headers = setup.headers();
    const { cards, csrf } = await setup.read(headers);
    const changedReviewText = JSON.stringify({
      ...cards[0]!.review,
      action: changedReview,
    });
    const tamperedReview = substituteStoredContent(setup.nats.store, ApprovalEvent.Requested,
      { review: changedReviewText });
    try {
      const read = await setup.app.inject({ url: '/api/conversations/conversation/approvals',
        headers });
      assert.equal(read.statusCode, 503);

      const decision = await setup.app.inject({
        method: HttpMethod.Write,
        url: '/api/conversations/conversation/approvals',
        headers: { ...headers, 'x-csrf-token': csrf },
        payload: { approvalId: cards[0]!.approvalId, decision: ApprovalState.Approved },
      });
      assert.equal(decision.statusCode, 503);
    } finally {
      tamperedReview.mockRestore();
    }
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Requested);
  } finally {
    await setup.close();
  }
}

it('refuses approval reads and decisions when the stored review digest does not match',
  rejectsChangedReviewDigest, approvalTimeoutMs);

/** Honour a recorded removal while the permission service still lags. */
async function rejectsOutdatedPermission()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    await setup.append('participation-conversation', 'participant.removed',
      { conversationId: 'conversation', participantId: 'alice', removedBy: ActorId.Owner });
    assert.equal((await setup.app.inject({ url: '/api/conversations/conversation/approvals',
      headers: setup.headers() })).statusCode, 403);
    assert.equal(setup.received(), 0);
  } finally {
    await setup.close();
  }
}

it('refuses review reads after conversation access is removed even while OpenFGA lags',
  rejectsOutdatedPermission, approvalTimeoutMs);

/** Keep unrelated streams outside the decision deadline. */
async function checksOnlyApprovalAuthority()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const session = setup.headers(), { cards, csrf } = await setup.read(session);
    const approvalId = cards[0]!.approvalId;
    const read = vi.spyOn(setup.nats.store, 'readStream');
    const head = vi.spyOn(setup.nats.store, 'head');
    const subscribe = vi.spyOn(setup.nats.store, 'subscribe');
    try {
      const response = await setup.app.inject({ method: HttpMethod.Write,
        url: '/api/conversations/conversation/approvals',
        headers: { ...session, 'x-csrf-token': csrf }, payload: { approvalId,
          decision: ApprovalState.Approved } });
      assert.equal(response.statusCode, 200, response.body);
      const relevant = new Set<string>(['ownership-test', 'member-alice', 'assistant-assistant',
        computerSubject, conversationStream, 'participation-conversation',
        'mcp-fixture', grantStream(toolRegistry, 'fixture'), `approval-${approvalId}`]);
      for (const [subject] of read.mock.calls)
        assert.ok(relevant.has(subject), subject);
      for (const [subject] of head.mock.calls) {
        if (subject !== undefined)
          assert.ok(relevant.has(subject), subject);
      }
      const subscribeCheck = expect(subscribe);
      subscribeCheck.not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
      head.mockRestore();
      subscribe.mockRestore();
    }
    assert.equal((await setup.call()).status, 200);
    assert.equal(setup.received(), 1);
  } finally {
    await setup.close();
  }
}

it('decides an approval using only its bound authority streams',
  checksOnlyApprovalAuthority, approvalTimeoutMs);

/** Intercept a real permission response after OpenFGA checks the member. */
async function permissionResponseProxy(
  setup: ApprovalFixture,
  afterAnswer: () => Promise<void>,
  relation: string = permissionRead,
)
{
  const originalUrl = setup.binding.apiUrl;
  let answered = false;

  /** Pass through the permission request and hold its first matching reply. */
  async function forward(request: IncomingMessage,
    reply: ServerResponse)
  {
    if (request.readableEncoding !== null)
      throw new Error('Unexpected proxy body');
    const bytes = await buffer(request);
    const body = bytes.toString();
    const response = await fetch(originalUrl + request.url, {
      method: request.method ?? HttpMethod.Write, headers: { 'content-type': 'application/json' }, body,
    });
    const text = await response.text();
    if (request.url?.endsWith('/check') && !answered) {
      const tuple = z.object({ relation: z.string() });
      const accessCheck = z.object({ tuple_key: tuple });
      const check = accessCheck.parse(JSON.parse(body));
      if (check.tuple_key.relation === relation) {
        answered = true;
        await afterAnswer();
      }
    }
    reply.writeHead(response.status, { 'content-type': 'application/json' });
    reply.end(text);
  }

  /** Return a local server error if forwarding the permission check fails. */
  function handle(request: IncomingMessage,
    reply: ServerResponse)
  {
    const response = forward(request, reply);
    void response.catch(fail);

    /** Include the reason from the test service in the failed response. */
    function fail(error: Error)
    {
      reply.writeHead(500);
      reply.end(String(error));
    }
  }
  const server = createServer(handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing proxy address');
  setup.binding.apiUrl = `http://127.0.0.1:${address.port}`;

  /** Restore the original permission service before releasing the local listener. */
  async function close()
  {
    setup.binding.apiUrl = originalUrl;
    server.close();
    await once(server, 'close');
  }
  return { close };
}

// A removal receipt must not turn a stale permission answer into a new baseline.

/** Never use a stale permission reply as the basis for reading an approval. */
async function refusesRemovalAfterPermission(kind: typeof AccessRole.Member | typeof participant,
  applied: boolean)
{
    const setup = await approvalFixture();
    try {
      await setup.call();
      let removed = false;

      /** Revoke access after the permission service has already decided. */
      async function removeAfterPermission()
      {
        removed = true;
        let removal: Awaited<ReturnType<typeof setup.append>>;
        if (kind === AccessRole.Member) {
          removal = await setup.append('member-alice', 'member.removed', {
            memberId: 'alice', removedBy: ActorId.Owner,
          });
        } else {
          removal = await setup.append('participation-conversation', 'participant.removed', {
            conversationId: 'conversation', participantId: 'alice', removedBy: ActorId.Owner,
          });
        }
        if (applied)
          await setup.auth.handler.handle(removal, setup.db);
      }
      const proxy = await permissionResponseProxy(setup, removeAfterPermission);
      try {
        const response = await setup.app.inject({
          url: '/api/conversations/conversation/approvals', headers: setup.headers(),
        });
        assert.equal(removed, true);
        assert.ok(response.statusCode >= 400);
        const bodyCheck = expect(response.body);
        bodyCheck.not.toContain('9007199254740993');
        const bodyCheckAgain = expect(response.body);
        bodyCheckAgain.not.toContain('hello');
      } finally {
        await proxy.close();
      }
    } finally {
      await setup.close();
    }
  };
it.each([
  [AccessRole.Member, false],
  [AccessRole.Member, true],
  [participant, false],
  [participant, true],
] as const)('hides approval cards when %s removal follows IAM (receipt applied: %s)',
  refusesRemovalAfterPermission, approvalTimeoutMs);

/** Include time spent in OpenFGA in the original request deadline. */
async function preservesApprovalDeadline()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const started = performance.now();
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(started);

    /** Advance the test clock only after the permission response arrives. */
    function expireAfterPermission()
    {
      clock.mockReturnValue(started + expiredAccessMs);
      return Promise.resolve();
    }
    const proxy = await permissionResponseProxy(setup, expireAfterPermission);
    try {
      const response = await setup.app.inject({
        url: '/api/conversations/conversation/approvals', headers: setup.headers(),
      });
      assert.equal(response.statusCode, 503);
      const bodyCheck = expect(response.body);
      bodyCheck.not.toContain('hello');
    } finally {
      clock.mockRestore();
      await proxy.close();
    }
  } finally {
    await setup.close();
  }
}

it('keeps the approval request deadline when IAM consumes the two-second budget',
  preservesApprovalDeadline, approvalTimeoutMs);

/** Read history before checking the small set of current permissions. */
async function keepsApprovalHistoryOutsideShortCheck()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const session = setup.headers();
    const { cards, csrf } = await setup.read(session);
    const approvalId = cards[0]!.approvalId;
    const originalRead = setup.nats.store.readStream.bind(setup.nats.store);

    /** Detect any full history read inside the short access check. */
    async function* refuseFullHistoryDuringShortCheck(
      ...parameters: Parameters<typeof originalRead>
    )
    {
      const [subject, fromSequence = 1, deadline = Infinity] = parameters;
      for await (const row of originalRead(...parameters)) {
        if (subject === conversationStream && fromSequence === 1 &&
            row.event.type !== SharedEvent.ConversationCreated &&
            deadline - performance.now() < 2100) {
          throw new Error('Whole conversation read during short access check');
        }
        yield row;
      }
    }
    const read = vi.spyOn(setup.nats.store, 'readStream');
    read.mockImplementation(refuseFullHistoryDuringShortCheck);
    try {
      const response = await setup.app.inject({ method: HttpMethod.Write,
        url: '/api/conversations/conversation/approvals',
        headers: { ...session, 'x-csrf-token': csrf },
        payload: { approvalId, decision: ApprovalState.Approved } });
      assert.equal(response.statusCode, 200, response.body);
    } finally {
      read.mockRestore();
    }
  } finally {
    await setup.close();
  }
}

it('carries checked approval facts into the short access check without rereading history',
  keepsApprovalHistoryOutsideShortCheck, approvalTimeoutMs);

/** Refuse a decision when the approved context changes during the final check. */
async function refusesApprovalChangeDuringFinalCheck(type: string)
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const { cards } = await setup.read();
    const approvalId = cards[0]!.approvalId;
    const current = await readApproval(setup.nats.store, 'test', approvalId);

    /** Save a message or close the conversation at the final access check. */
    async function changeDuringFinalCheck()
    {
      if (type === SharedEvent.MessagePosted) {
        const encrypted = ({ utterance: 'Withdraw the request' });
        await setup.append(conversationStream, type, {
          conversationId: 'conversation', authorId: 'alice', authorKind: MessageField.Human,
          contentType: MessageField.Text, ...encrypted,
        });
      } else {
        await setup.append('participation-conversation', type, {
          conversationId: 'conversation', closedBy: 'alice',
        });
      }
    }
    const result = await decideApproval(setup.nats.store, 'test', approvalId,
      'alice', ApprovalState.Approved, true, changeDuringFinalCheck, current);
    assert.equal(result.status, 'conflict');
    const rows = await history(setup.nats.store, `approval-${approvalId}`, 'test');
    assert.equal(rows.length, 1);
    assert.equal(setup.received(), 0);
  } finally {
    await setup.close();
  }
}

it.each([SharedEvent.MessagePosted, conversationClosed])(
  'refuses an approval when %s arrives during its final access check',
  refusesApprovalChangeDuringFinalCheck, approvalTimeoutMs);

/** Allow denial when the request lacks enough information to approve it. */
async function deniesIncompleteReview()
{
  const setup = await approvalFixture();
  try {
    const argumentsText = '{"note":"hello","amount":100}';
    assert.equal((await setup.call(argumentsText)).status, 403);
    const { cards } = await setup.read();
    assert.equal(cards.length, 1);
    const responseCheck = expect(cards[0]);
    responseCheck.toMatchObject({ state: ApprovalState.Requested, missingFields: ['order'],
      canApprove: false, canDeny: true, canDecide: false });
    assert.equal((await setup.decide()).statusCode, 409);
    assert.equal((await setup.call(argumentsText)).status, 403);
    assert.equal((await setup.decide(ApprovalState.Rejected)).statusCode, 200);
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Denied);
    assert.equal(setup.received(), 0);
  } finally {
    await setup.close();
  }
}

it('records missing review fields, blocks approval and still permits requester denial',
  deniesIncompleteReview, approvalTimeoutMs);

/** Keep cancellation final when the operator takes control. */
async function refusesCallsAndApprovalsDuringControl()
{
  const setup = await approvalFixture();
  try {
    assert.equal((await setup.call()).status, 403);
    const data = { assistantId: 'assistant', computerId: 'computer', generation: 1,
      podUid: 'fixture', conversationId: 'conversation', requesterId: 'alice',
      requesterEventId: turnId, takeoverId: 'control', leaseId: 'control',
      reason: controlRequested, affectedTurnIds: [turnId] };
    await setup.append(computerSubject, TakeoverRecord.Requested, data);
    assert.equal((await setup.decide()).statusCode, 409);
    assert.equal((await setup.call()).status, 403);
    assert.equal((await setup.decide(ApprovalState.Rejected)).statusCode, 409);
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Cancelled);
  } finally {
    await setup.close();
  }
}

it('keeps the saved cancellation final after a late approval or denial',
  refusesCallsAndApprovalsDuringControl);

/** Reject even a previously approved call after control is requested. */
async function refusesApprovedOldTokenDuringControl()
{
  const setup = await approvalFixture();
  try {
    assert.equal((await setup.call()).status, 403);
    assert.equal((await setup.decide()).statusCode, 200);
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Approved);
    const oldHeaders = await setup.issue();
    const accepted = expect(await setup.credentials.check(oldHeaders));
    accepted.toMatchObject({
      turn: { turn: turnId, requester: 'alice' },
    });
    const control = {
      assistantId: 'assistant', computerId: 'computer', generation: 1,
      podUid: 'fixture', conversationId: 'conversation', requesterId: 'alice',
      requesterEventId: turnId, takeoverId: 'control', leaseId: 'control',
      reason: controlRequested, affectedTurnIds: [turnId],
    };
    await setup.append(computerSubject, TakeoverRecord.Requested, control);

    const held = expect(setup.credentials.check(oldHeaders));
    await held.rejects.toThrow('Computer control is pending');
    const renewal = expect(setup.issue());
    await renewal.rejects.toThrow('Computer control is pending');
    assert.equal((await setup.call(undefined, oldHeaders)).status, 403);
    assert.equal(setup.received(), 0);
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Cancelled);
  } finally {
    await setup.close();
  }
}

it('refuses an approved call with an old token because computer control is pending',
  refusesApprovedOldTokenDuringControl, approvalTimeoutMs);

/** Avoid reading unrelated budget history while deciding an approval. */
async function decidesWithoutBudgetHistory()
{
  const setup = await approvalFixture();
  try {
    assert.equal((await setup.call()).status, 403);
    const readStream = setup.nats.store.readStream.bind(setup.nats.store);
    let budgetReads = 0;

    /** Detect unrelated budget reads during the approval request. */
    async function* readApprovalStreams(...args: Parameters<typeof readStream>)
    {
      if (args[0] === budgetStream) {
        budgetReads++;
        throw new Error('Unrelated budget history is unavailable');
      }
      yield* readStream(...args);
    }
    const reading = vi.spyOn(setup.nats.store, 'readStream');
    reading.mockImplementation(readApprovalStreams);
    try {
      assert.equal((await setup.decide()).statusCode, 200);
      assert.equal(budgetReads, 0);
    } finally {
      reading.mockRestore();
    }
    assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Approved);
    assert.equal((await setup.call()).status, 200);
    assert.equal(setup.received(), 1);
  } finally {
    await setup.close();
  }
}

it('decides an approval without reading unrelated budget history',
  decidesWithoutBudgetHistory, approvalTimeoutMs);

/** Reject a decision if someone asked to take control during the check. */
async function refusesIntentDuringApprovalChecks()
{
  const setup = await approvalFixture();
  try {
    assert.equal((await setup.call()).status, 403);
    let intended = false;

    /** Request control after the permission service allows the call. */
    async function intendAfterPermission()
    {
      await setup.append(computerSubject, TakeoverRecord.Requested, {
        assistantId: 'assistant', computerId: 'computer', generation: 1,
        podUid: 'fixture', conversationId: 'conversation', requesterId: 'alice',
        requesterEventId: turnId, takeoverId: 'control', leaseId: 'control',
        reason: controlRequested, affectedTurnIds: [turnId],
      });
      intended = true;
    }
    const proxy = await permissionResponseProxy(setup, intendAfterPermission, 'use');
    try {
      assert.equal((await setup.decide()).statusCode, 503);
      assert.equal(intended, true);
      assert.equal((await setup.read()).cards[0]?.state, ApprovalState.Cancelled);
      assert.equal(setup.received(), 0);
      const rows = await history(setup.nats.store, 'approval-' +
        (await setup.read()).cards[0]!.approvalId, 'test');

      /** Identify a recorded approval decision in this conversation. */
      function isDecision(row: typeof rows[number])
      {
        return row.event.type === ApprovalEvent.Decided;
      }
      assert.equal(rows.some(isDecision), false);
    } finally {
      await proxy.close();
    }
  } finally {
    await setup.close();
  }
}

it('refuses intent saved during approval permission checks before saving a decision',
  refusesIntentDuringApprovalChecks, approvalTimeoutMs);

it('returns the same refusal for missing and inaccessible approvals to one authorised caller',

  /** Give the same refusal for an inaccessible or absent approval. */
  async function hidesApprovalExistence()
  {
    const setup = await approvalFixture();
    try {
      await setup.call();
      const session = setup.headers();
      const { cards, csrf } = await setup.read(session);
      assert.equal(cards.length, 1);
      const current = await readApproval(setup.nats.store, 'test', cards[0]!.approvalId);
      const requesterApprovalId = 'b'.repeat(64);
      const conversationApprovalId = 'c'.repeat(64);
      const foreignRequester = { ...current.request, approvalId: requesterApprovalId,
        requesterId: 'bob' };
      const foreignConversation = { ...current.request, approvalId: conversationApprovalId,
        conversationId: 'other-conversation' };
      await setup.append('approval-' + requesterApprovalId, ApprovalEvent.Requested,
        foreignRequester);
      await setup.append('approval-' + conversationApprovalId, ApprovalEvent.Requested,
        foreignConversation);
      const siloApprovalId = 'd'.repeat(64);
      const foreignSilo = envelope('foreign', `approval-${siloApprovalId}`,
        ApprovalEvent.Requested, { ...current.request, approvalId: siloApprovalId });
      await setup.stopDispatch();
      await setup.runtime.stop();
      await setup.nats.seed([foreignSilo]);
      const approvalIds = [requesterApprovalId, conversationApprovalId,
        siloApprovalId, 'a'.repeat(64)];
      for (const approvalId of approvalIds) {
        const request = { method: HttpMethod.Write,
          url: '/api/conversations/conversation/approvals',
          headers: { ...session, 'x-csrf-token': csrf },
          payload: { approvalId, decision: ApprovalState.Rejected } };
        const response = await setup.app.inject(request);
        assert.equal(response.statusCode, 403, approvalId);
        assert.deepEqual(messageObjectSchema.parse(response.json()), { status: ApprovalState.Refused },
          approvalId);
      }
    } finally {
      await setup.close();
    }
  });

/** Record a request to stop the Computer before an approval is decided. */
async function saveTakeover(setup: ApprovalFixture)
{
  const control = { assistantId: 'assistant', computerId: 'computer', generation: 1,
    podUid: 'fixture', conversationId: 'conversation', requesterId: 'alice',
    requesterEventId: turnId, takeoverId: 'control', leaseId: 'control',
    reason: controlRequested, affectedTurnIds: [turnId] };
  await setup.append(computerSubject, TakeoverRecord.Requested, control);
}

/** Save one cancellation when an authorised member decides during takeover. */
async function savesAuthorisedHttpCancellation()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const session = setup.headers();
    const { cards, csrf } = await setup.read(session);
    const approvalId = cards[0]!.approvalId;
    const subject = `approval-${approvalId}`;
    await saveTakeover(setup);
    const response = await setup.app.inject({ method: HttpMethod.Write,
      url: '/api/conversations/conversation/approvals',
      headers: { ...session, 'x-csrf-token': csrf },
      payload: { approvalId, decision: ApprovalState.Rejected } });
    assert.equal(response.statusCode, 409, response.body);
    const rows = await history(setup.nats.store, subject, 'test');
    assert.equal(rows.length, 2);
    assert.equal(rows[1]!.event.type, ApprovalEvent.Cancelled);
    const dataCheck = expect(rows[1]!.event.data);
    dataCheck.toEqual({ approvalId, cancelReason: operatorControl });
    await setup.restartReader();
    const restored = await setup.read(session);
    const responseCheck = expect(restored.cards[0]);
    responseCheck.toMatchObject({ state: ApprovalState.Cancelled, cancelReason: operatorControl,
      endedAt: rows[1]!.event.time });
    const historyCheck = expect(await history(setup.nats.store, subject, 'test'));
    historyCheck.toEqual(rows);
  } finally {
    await setup.close();
  }
}

it('saves one takeover cancellation through an authorised HTTP decision',
  savesAuthorisedHttpCancellation);

/** Keep a different conversation’s approval and control records untouched. */
async function refusesForeignTakeoverCancellation()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const session = setup.headers();
    const { cards, csrf } = await setup.read(session);
    const current = await readApproval(setup.nats.store, 'test', cards[0]!.approvalId);
    const approvalId = 'c'.repeat(64);
    const subject = `approval-${approvalId}`;
    const request = { ...current.request, approvalId, conversationId: 'other-conversation' };
    await setup.append(subject, ApprovalEvent.Requested, request);
    await saveTakeover(setup);
    const before = await history(setup.nats.store, subject, 'test');
    const readStream = setup.nats.store.readStream.bind(setup.nats.store);
    const foreignConversationReads: string[] = [];

    /** Observe whether approval lookup opens an unrelated conversation. */
    async function* recordForeignConversation(...args: Parameters<typeof readStream>)
    {
      if (args[0] === otherConversationStream) {
        foreignConversationReads.push(args[0]);
      }
      yield* readStream(...args);
    }
    const reader = vi.spyOn(setup.nats.store, 'readStream');
    reader.mockImplementation(recordForeignConversation);
    const response = await setup.app.inject({ method: HttpMethod.Write,
      url: '/api/conversations/conversation/approvals',
      headers: { ...session, 'x-csrf-token': csrf },
      payload: { approvalId, decision: ApprovalState.Rejected } });
    const foreignConversationReadsCheck = expect(foreignConversationReads);
    foreignConversationReadsCheck.toEqual([]);
    assert.equal(response.statusCode, 403, response.body);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: ApprovalState.Refused });
    const historyCheck = expect(await history(setup.nats.store, subject, 'test'));
    historyCheck.toEqual(before);
  } finally {
    vi.restoreAllMocks();
    await setup.close();
  }
}

it('refuses a foreign chat approval without saving its takeover cancellation',
  refusesForeignTakeoverCancellation);

/** Refuse to cancel on behalf of a requester who just lost access. */
async function refusesTakeoverCancellationAfterRemoval(removal: typeof AccessRole.Member | typeof participant)
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const session = setup.headers();
    const { cards, csrf } = await setup.read(session);
    const approvalId = cards[0]!.approvalId;
    const subject = `approval-${approvalId}`;
    await saveTakeover(setup);
    const before = await history(setup.nats.store, subject, 'test');
    const readStream = setup.nats.store.readStream.bind(setup.nats.store);
    let removed = false;

    /** Remove access while the route is still reading the original approval. */
    async function* removeDuringRead(...args: Parameters<typeof readStream>)
    {
      for await (const row of readStream(...args)) {
        if (args[0] === subject && !removed) {
          removed = true;
          if (removal === AccessRole.Member) {
            await setup.append('member-alice', 'member.removed', {
              memberId: 'alice', removedBy: ActorId.Owner,
            });
          } else {
            await setup.append('participation-conversation', 'participant.removed', {
              conversationId: 'conversation', participantId: 'alice', removedBy: ActorId.Owner,
            });
          }
        }
        yield row;
      }
    }
    const reader = vi.spyOn(setup.nats.store, 'readStream');
    reader.mockImplementation(removeDuringRead);
    try {
      const response = await setup.app.inject({ method: HttpMethod.Write,
        url: '/api/conversations/conversation/approvals',
        headers: { ...session, 'x-csrf-token': csrf },
        payload: { approvalId, decision: ApprovalState.Rejected } });
      assert.equal(removed, true);
      assert.equal(response.statusCode, 403, response.body);
    } finally {
      reader.mockRestore();
    }
    const historyCheck = expect(await history(setup.nats.store, subject, 'test'));
    historyCheck.toEqual(before);
  } finally {
    await setup.close();
  }
}

it.each([AccessRole.Member, participant] as const)(
  'saves no takeover cancellation after %s removal during approval history loading',
  refusesTakeoverCancellationAfterRemoval);
