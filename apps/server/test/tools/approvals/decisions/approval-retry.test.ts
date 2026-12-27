/** @file Require proof of non-dispatch and a valid approval before a tool call can be retried. */

import assert from 'node:assert/strict';
import { z } from 'zod';
import { expect, it, vi } from 'vitest';

import { localUsageReporter } from '@opencrane/budgets-settlement/usage';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import type { RetainedCall } from '@opencrane/tools-approvals/types';
import { chatFeedSchema } from '@opencrane/protocol-chat-feed';
import { originalCallStatusSchema } from '@opencrane/protocol-tools-call-status';
import { conversations, readConversation } from '@opencrane/projections/conversations';
import { readApproval } from '@opencrane/models/approvals';
import { ingestUsage } from '@opencrane/models/gateway';
import { envelope } from '@opencrane/event-store/model-event';
import { grantStream } from '@opencrane/authz/members';
import { messageObjectSchema } from '@opencrane/protocol-json';

import type { ApprovalFixture } from '../../../support/approvals/approval-fixture.types.ts';
import { approvalFixture } from '../../../support/approvals/approval-fixture.ts';
import { AccessRole, ActorId, SharedEvent, SessionFrame } from '../../../conversations/examples.ts';
import { computerSubject } from '../../../computers/control/examples.ts';
import {
  ApprovalEvent, ApprovalState, Cancellation, DispatchEvidence,
  approvalTimeoutMs, allowCall, approvalUsed, toolRegistry, conversationStream,
  otherPermitId, otherApprovalId, RetryChange, turnId, stopRequested,
} from './examples.ts';

const liveReceiptMs = 5_000;

/** Keep the original call available until the local bridge receipt expires. */
function receiptExpiry()
{
  const deadline = new Date(Date.now() + liveReceiptMs);
  return deadline.toISOString();
}

/** Identify the exact Computer, turn and tool still waiting for an approved call. */
function heldRequest(approvalId: string): RetainedCall
{
  return {
    approvalId, turnId, callId: 'approval-call',
    conversationId: 'conversation', computerId: 'computer', generation: 1,
    serverId: 'fixture', connectionId: 'installed', toolName: 'write',
    expiresAt: receiptExpiry(),
  };
}

/** Require both attempts to share a request id and keep their arguments private. */
async function checkBothAttempts(setup: ApprovalFixture)
{
  await setup.runner.run(conversations);
  const feed = await readConversation(setup.db, 'test', 'conversation');

  /** Select the recorded dispatches for the original call and its retry. */
  function isAttempt(row: typeof feed.rows[number])
  {
    return row.type === ApprovalEvent.Dispatched;
  }
  const attempts = feed.rows.filter(isAttempt);
  assert.equal(attempts.length, 2);
  const dataCheck = expect(attempts[0]?.data);
  dataCheck.toMatchObject({ outcome: DispatchEvidence.NotSent,
    evidence: 'connection_refused', callId: 'approval-call' });
  const attemptSchema = z.object({ logicalRequestId: z.string() });
  const firstAttempt = attemptSchema.parse(attempts[0]?.data);
  const dataCheckAgain = expect(attempts[1]?.data);
  dataCheckAgain.toMatchObject({ outcome: DispatchEvidence.Sent, evidence: DispatchEvidence.Reply,
    callId: 'approval-call',
    logicalRequestId: firstAttempt.logicalRequestId });
  for (const attempt of attempts) {
    assert.ok(!Number.isNaN(Date.parse(attempt.time)));
    const dataCheck = expect(attempt.data);
    dataCheck.not.toHaveProperty('arguments');
  }
  chatFeedSchema.parse({ ...feed, computerState: SessionFrame.Ready });
}

/** Permit one matching retry after proof that the original call was never sent. */
async function retriesOnlyVerifiedNonDispatch()
{
  let signal: RetainedCall | undefined;

  /** Return the original call only while its bridge connection remains valid. */
  function retainedCall()
  {
    return Promise.resolve(signal);
  }
  const setup = await approvalFixture(false, retainedCall);
  try {
    await setup.call();
    await setup.decide();
    await setup.refuseMcpConnection();
    assert.equal((await setup.call()).status, 503);
    await setup.restart();
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    const { cards } = await setup.read();
    const responseCheck = expect(cards[0]);
    responseCheck.toMatchObject({ state: ApprovalState.Uncertain, canRetry: true });
    const responseCheckAgain = expect(cards[0]);
    responseCheckAgain.toHaveProperty('usedAt');
    const firstUse = cards[0]!;
    signal = heldRequest(firstUse.approvalId);
    const liveSignal = signal;
    signal = undefined;
    assert.equal((await setup.decide('retry')).statusCode, 409);
    signal = { ...liveSignal, expiresAt: receiptExpiry() };
    const retries = await Promise.all([setup.decide('retry'), setup.decide('retry')]);

    /** Compare the HTTP results without relying on which request won the race. */
    function statusCode(response: typeof retries[number])
    {
      return response.statusCode;
    }
    const statuses = retries.map(statusCode);
    statuses.sort();
    const statusesCheck = expect(statuses);
    statusesCheck.toEqual([200, 409]);
    const authorised = (await setup.read()).cards[0]!;
    const authorisedCheck = expect(authorised);
    authorisedCheck.toHaveProperty('usedAt', firstUse.usedAt);
    const authorisedCheckAgain = expect(authorised);
    authorisedCheckAgain.toHaveProperty('decidedAt', firstUse.decidedAt);
    assert.equal((await setup.call()).status, 403);
    assert.equal(setup.received(), 0);
    const replacementHeaders = { 'x-opencrane-approval-id': firstUse.approvalId };
    const changedArguments = '{"order":9007199254740993,"note":"changed","amount":1.00e2}';
    assert.equal((await setup.call(changedArguments, replacementHeaders)).status, 403);
    assert.equal(setup.received(), 0);
    assert.equal((await setup.call(undefined, replacementHeaders)).status, 200);
    assert.equal(setup.received(), 1);
    await setup.restart();
    const retryReporter = localUsageReporter(setup.actor);
    await ingestUsage(retryReporter, setup.options.usageFile);
    await ingestUsage(retryReporter, setup.options.usageFile);
    const retried = (await setup.read()).cards[0]!;
    const retriedCheck = expect(retried);
    retriedCheck.toMatchObject({ state: ApprovalState.Uncertain, usedAt: firstUse.usedAt,
      decidedAt: firstUse.decidedAt });
    assert.ok(retried.uses);
    assert.equal(retried.uses.length, 2);
    assert.deepEqual(retried.uses?.[0], firstUse.uses?.[0]);
    await checkBothAttempts(setup);
  } finally {
    await setup.close();
  }
}

it('permits one unchanged retry only after the gateway proves no dispatch',
  retriesOnlyVerifiedNonDispatch, approvalTimeoutMs);

/** Show the retry choice in both tabs without exposing the original arguments. */
async function readInTwoTabs(setup: ApprovalFixture, url: string)
{
  const tabs = await Promise.all([
    setup.app.inject({ url, headers: setup.headers() }),
    setup.app.inject({ url, headers: setup.headers() }),
  ]);
  for (const tab of tabs) {
    assert.equal(originalCallStatusSchema.parse(tab.json()).retry, 'eligible');
    const bodyCheck = expect(tab.body);
    bodyCheck.not.toContain('hello');
    const bodyCheckAgain = expect(tab.body);
    bodyCheckAgain.not.toContain('9007199254740993');
  }
}

/** End retries as soon as the original Computer disappears. */
async function checkRestartedComputer(setup: ApprovalFixture, url: string)
{
  await setup.append(computerSubject, 'computer.lost', {
    assistantId: 'assistant', computerId: 'computer',
  });
  const ended = await setup.app.inject({ url, headers: setup.headers() });
  assert.equal(originalCallStatusSchema.parse(ended.json()).retry, 'ended');
  await setup.append(computerSubject, SharedEvent.ComputerReady, {
    assistantId: 'assistant', computerId: 'computer', generation: 2, podUid: 'new-pod',
  });
  const restarted = await setup.app.inject({ url, headers: setup.headers() });
  assert.equal(originalCallStatusSchema.parse(restarted.json()).retry, 'ended');
  const outsider = await setup.app.inject({ url, headers: setup.headers('bob') });
  assert.equal(outsider.statusCode, 403);
}

/** Keep the saved status read-only and bound to the original live connection. */
async function readsOriginalCallWithoutChangingIt()
{
  let readerFails = false;
  let liveReads = 0;
  let signal: RetainedCall | undefined;

  /** Return the original call only while its bridge connection remains valid. */
  function retainedCall()
  {
    liveReads++;
    if (readerFails)
      return Promise.reject(new Error('Bridge receipt unavailable'));
    return Promise.resolve(signal);
  }
  const setup = await approvalFixture(false, retainedCall);
  try {
    await setup.call();
    assert.equal((await setup.decide()).statusCode, 200);
    await setup.refuseMcpConnection();
    assert.equal((await setup.call()).status, 503);
    await setup.restart();
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    const card = (await setup.read()).cards[0]!;
    const permitId = card.uses?.[0]?.permitId;
    assert.notEqual(permitId, undefined);
    const url = `/api/conversations/conversation/tool-requests/${card.approvalId}`;
    const anonymous = await setup.app.inject({ url });
    assert.equal(anonymous.statusCode, 401);
    const append = vi.spyOn(setup.nats.store, 'append');
    const first = await setup.app.inject({ url, headers: setup.headers() });
    assert.equal(first.statusCode, 200);
    const unconfirmed = originalCallStatusSchema.parse(first.json());
    const unconfirmedCheck = expect(unconfirmed);
    unconfirmedCheck.toMatchObject({ logicalRequestId: card.approvalId,
      approvalId: card.approvalId, turnId, retry: ApprovalState.Unknown });
    assert.equal(unconfirmed.attempts.length, 1);
    const responseCheck = expect(unconfirmed.attempts[0]);
    responseCheck.toMatchObject({ requestId: permitId,
      outcome: DispatchEvidence.NotSent, evidence: 'connection_refused' });
    assert.ok(!Number.isNaN(Date.parse(unconfirmed.attempts[0]!.startedAt!)));
    signal = heldRequest(card.approvalId);
    await readInTwoTabs(setup, url);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    const beforeForeignRead = liveReads;
    const foreignRead = await setup.app.inject({ url, headers: setup.headers('bob') });
    assert.equal(foreignRead.statusCode, 403);
    assert.equal(liveReads, beforeForeignRead);
    signal = { ...signal, generation: 2 };
    const wrongGeneration = await setup.app.inject({ url, headers: setup.headers() });
    assert.equal(originalCallStatusSchema.parse(wrongGeneration.json()).retry, ApprovalState.Unknown);
    signal = { ...signal, generation: 1, toolName: 'other' };
    const wrongTool = await setup.app.inject({ url, headers: setup.headers() });
    assert.equal(originalCallStatusSchema.parse(wrongTool.json()).retry, ApprovalState.Unknown);
    signal = { ...signal, toolName: 'write' };
    readerFails = true;
    const missingReceipt = await setup.app.inject({ url, headers: setup.headers() });
    assert.equal(originalCallStatusSchema.parse(missingReceipt.json()).retry, ApprovalState.Unknown);
    readerFails = false;
    signal = { ...signal, callId: 'different-call' };
    const wrongCall = await setup.app.inject({ url, headers: setup.headers() });
    assert.equal(originalCallStatusSchema.parse(wrongCall.json()).retry, ApprovalState.Unknown);
    signal = { ...signal, callId: 'approval-call', expiresAt: new Date(0).toISOString() };
    const expired = await setup.app.inject({ url, headers: setup.headers() });
    assert.equal(originalCallStatusSchema.parse(expired.json()).retry, ApprovalState.Unknown);
    signal = { ...signal, expiresAt: receiptExpiry() };
    await checkRestartedComputer(setup, url);
  } finally {
    await setup.close();
  }
}

it('reads a saved call in two tabs only while its original bridge hold is live',
  readsOriginalCallWithoutChangingIt, approvalTimeoutMs);

/** Give the same answer for a saved or missing call after access is lost. */
async function hidesCallPresenceAfterAccessLoss()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    const approvalId = (await setup.read()).cards[0]!.approvalId;
    const existingUrl = `/api/conversations/conversation/tool-requests/${approvalId}`;
    const missingUrl = `/api/conversations/conversation/tool-requests/${'c'.repeat(64)}`;
    const missingForMember = await setup.app.inject({
      url: missingUrl, headers: setup.headers(),
    });
    assert.equal(missingForMember.statusCode, 403);
    const jsonCheck = expect(messageObjectSchema.parse(missingForMember.json()));
    jsonCheck.toEqual({ status: ApprovalState.Refused });
    const removed = await setup.append('participation-conversation', 'participant.removed', {
      conversationId: 'conversation', participantId: 'alice', removedBy: ActorId.Owner,
    });
    await setup.auth.handler.handle(removed, setup.db);
    for (const headers of [setup.headers(), setup.headers('bob')]) {
      const existing = await setup.app.inject({ url: existingUrl, headers });
      const missing = await setup.app.inject({ url: missingUrl, headers });
      assert.equal(existing.statusCode, 403);
      const jsonCheck = expect(messageObjectSchema.parse(existing.json()));
      jsonCheck.toEqual({ status: ApprovalState.Refused });
      assert.equal(missing.statusCode, existing.statusCode);
      const jsonCheckAgain = expect(messageObjectSchema.parse(missing.json()));
      jsonCheckAgain.toEqual(messageObjectSchema.parse(existing.json()));
    }
  } finally {
    await setup.close();
  }
}

it('gives removed and foreign callers the same refusal for saved and missing calls',
  hidesCallPresenceAfterAccessLoss, approvalTimeoutMs);

/** Keep the requester’s call private from other active participants. */
async function hidesCallPresenceFromAnotherParticipant()
{
  const setup = await approvalFixture();
  try {
    const joined = await setup.append('member-bob', SharedEvent.MemberJoined, {
      memberId: 'bob', email: 'bob@example.test', displayName: 'Bob', role: AccessRole.Admin,
    });
    await setup.auth.handler.handle(joined, setup.db);
    const added = await setup.append('participation-conversation', 'participant.added', {
      conversationId: 'conversation', participantId: 'bob', addedBy: 'alice',
    });
    await setup.auth.handler.handle(added, setup.db);
    await setup.call();
    const approvalId = (await setup.read()).cards[0]!.approvalId;
    const urls = [
      `/api/conversations/conversation/tool-requests/${approvalId}`,
      `/api/conversations/conversation/tool-requests/${'c'.repeat(64)}`,
    ];
    for (const url of urls) {
      const response = await setup.app.inject({ url, headers: setup.headers('bob') });
      assert.equal(response.statusCode, 403);
      const jsonCheck = expect(messageObjectSchema.parse(response.json()));
      jsonCheck.toEqual({ status: ApprovalState.Refused });
    }
  } finally {
    await setup.close();
  }
}

it('hides saved and missing call status from another current participant',
  hidesCallPresenceFromAnotherParticipant, approvalTimeoutMs);

/** Record the approved call and the gateway’s original observation. */
async function saveAttempt(setup: ApprovalFixture, approvalId: string, permitId: string)
{
  await setup.append(`approval-${approvalId}`, ApprovalEvent.Used, {
    approvalId, permitId,
  });
  const decision = envelope('test', `decision-${permitId}`, ApprovalEvent.Recorded, {
    requestId: permitId, permitId, route: 'mcp', outcome: allowCall,
    reason: approvalUsed, contextDigest: 'a'.repeat(64),
    callId: 'approval-call', logicalRequestId: approvalId,
    serverId: 'fixture', toolName: 'write', requesterId: 'alice',
    assistantId: 'assistant', conversationId: 'conversation', turnId,
  });
  decision.correlation.approval = approvalId;
  await setup.nats.seed([decision]);
  const observation = toolDispatchRecordedDataSchema.parse({
    conversationId: 'conversation', turnId, callId: 'approval-call',
    serverId: 'fixture', toolName: 'write', requestId: permitId,
    logicalRequestId: approvalId, approvalId,
    startedAt: new Date().toISOString(), durationMs: 1,
    outcome: DispatchEvidence.NotSent, evidence: 'connection_refused',
  });
  const observed = envelope('test', `decision-${permitId}`,
    ApprovalEvent.Dispatched, observation);
  await setup.nats.seed([observed]);
  return { observed, observation };
}

/** Confirm that only the original permit can authorise an unchanged retry. */
async function checkOriginalAttempt(setup: ApprovalFixture, url: string, permitId: string)
{
  const eligible = await setup.app.inject({ url, headers: setup.headers() });
  assert.equal(eligible.statusCode, 200);
  const parseCheck = expect(originalCallStatusSchema.parse(eligible.json()));
  parseCheck.toMatchObject({
    retry: 'eligible', attempts: [{ requestId: permitId,
      outcome: DispatchEvidence.NotSent, evidence: 'connection_refused' }],
  });
}

/** Do not rely on evidence recorded for a different call or silo. */
async function refusesAnotherCallsObservation()
{
  let signal: RetainedCall | undefined;

  /** Return the original call only while its bridge connection remains valid. */
  function retainedCall()
  {
    return Promise.resolve(signal);
  }
  const setup = await approvalFixture(false, retainedCall);
  try {
    await setup.call();
    assert.equal((await setup.decide()).statusCode, 200);
    const card = (await setup.read()).cards[0]!;
    const permitId = '11111111-1111-4111-8111-111111111111';
    const { observed, observation } = await saveAttempt(setup, card.approvalId, permitId);
    signal = heldRequest(card.approvalId);
    const url = `/api/conversations/conversation/tool-requests/${card.approvalId}`;
    await checkOriginalAttempt(setup, url, permitId);
    const originalRead = setup.nats.store.readStream.bind(setup.nats.store);

    /** Supply evidence for another request to check the call identity. */
    async function* readWithOtherCall(...args: Parameters<typeof originalRead>)
    {
      for await (const row of originalRead(...args)) {
        if (row.event.id === observed.id) {
          const otherCall = { ...observation, logicalRequestId: 'b'.repeat(64) };
          yield { ...row, event: { ...row.event, data: otherCall } };
        } else {
          yield row;
        }
      }
    }
    const otherCallReader = vi.spyOn(setup.nats.store, 'readStream');
    otherCallReader.mockImplementation(readWithOtherCall);
    try {
      const response = await setup.app.inject({ url, headers: setup.headers() });
      assert.equal(response.statusCode, 200);
      const status = originalCallStatusSchema.parse(response.json());
      assert.equal(status.retry, ApprovalState.Unknown);
      assert.equal(status.attempts.length, 1);
      const responseCheck = expect(status.attempts[0]);
      responseCheck.toMatchObject({ requestId: permitId });
      const responseCheckAgain = expect(status.attempts[0]);
      responseCheckAgain.not.toHaveProperty('outcome');
    } finally {
      otherCallReader.mockRestore();
    }
    await setup.append(conversationStream, SharedEvent.TurnFailed, {
      conversationId: 'conversation', turnId, reason: Cancellation.Computer,
    });
    const ended = await setup.app.inject({ url, headers: setup.headers() });
    assert.equal(originalCallStatusSchema.parse(ended.json()).retry, 'ended');
    const foreignObservation = { ...observation };
    const foreign = envelope('foreign', `decision-${permitId}`,
      ApprovalEvent.Dispatched, foreignObservation);

    /** Supply a record from another silo in the original decision stream. */
    async function* readWithForeignObservation(...parameters: Parameters<typeof originalRead>)
    {
      const [subject] = parameters;
      yield* originalRead(...parameters);
      if (subject === `decision-${permitId}`) {
        yield { sequence: Number.MAX_SAFE_INTEGER, event: foreign };
      }
    }
    const reader = vi.spyOn(setup.nats.store, 'readStream');
    reader.mockImplementation(readWithForeignObservation);
    try {
      const unavailable = await setup.app.inject({ url, headers: setup.headers() });
      assert.equal(unavailable.statusCode, 503);
      const jsonCheck = expect(messageObjectSchema.parse(unavailable.json()));
      jsonCheck.toEqual({ status: ApprovalState.Unavailable });
    } finally {
      reader.mockRestore();
    }
  } finally {
    await setup.close();
  }
}

it('keeps a different call observation out of original call status',
  refusesAnotherCallsObservation, approvalTimeoutMs);

/** Require the original decision before allowing another attempt. */
async function leavesUnprovedAttemptWithoutDecision()
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    assert.equal((await setup.decide()).statusCode, 200);
    const approvalId = (await setup.read()).cards[0]!.approvalId;
    const permitId = '11111111-1111-4111-8111-111111111111';
    await setup.append(`approval-${approvalId}`, ApprovalEvent.Used, {
      approvalId, permitId,
    });
    const observation = toolDispatchRecordedDataSchema.parse({
      conversationId: 'conversation', turnId, callId: 'approval-call',
      serverId: 'fixture', toolName: 'write', requestId: permitId,
      logicalRequestId: approvalId, approvalId,
      startedAt: new Date().toISOString(), durationMs: 1,
      outcome: DispatchEvidence.NotSent, evidence: 'connection_refused',
    });
    const observed = envelope('test', `decision-${permitId}`,
      ApprovalEvent.Dispatched, observation);
    await setup.nats.seed([observed]);
    const url = `/api/conversations/conversation/tool-requests/${approvalId}`;
    const response = await setup.app.inject({ url, headers: setup.headers() });
    assert.equal(response.statusCode, 200);
    const status = originalCallStatusSchema.parse(response.json());
    assert.equal(status.attempts.length, 1);
    const responseCheck = expect(status.attempts[0]);
    responseCheck.toMatchObject({ requestId: permitId });
    const responseCheckAgain = expect(status.attempts[0]);
    responseCheckAgain.not.toHaveProperty('outcome');
  } finally {
    await setup.close();
  }
}

it('does not trust an observation without its saved decision',
  leavesUnprovedAttemptWithoutDecision, approvalTimeoutMs);

const replyEvidence = [
  DispatchEvidence.AdapterReply, DispatchEvidence.Reply, DispatchEvidence.AdapterUncertain,
  DispatchEvidence.Uncertain, DispatchEvidence.Absent, DispatchEvidence.OtherApproval,
    DispatchEvidence.OtherPermit,
] as const;

/** Distinguish a confirmed reply from a missing or uncertain delivery record. */
async function reportsToolReply(evidence: typeof replyEvidence[number])
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    assert.equal((await setup.decide()).statusCode, 200);
    const approved = (await setup.read()).cards[0]!;
    const permitId = '11111111-1111-4111-8111-111111111111';
    await setup.append(`approval-${approved.approvalId}`, ApprovalEvent.Used, {
      approvalId: approved.approvalId, permitId,
    });
    if (evidence !== DispatchEvidence.Absent) {
      let savedEvidence = evidence;
      if (evidence === DispatchEvidence.OtherApproval || evidence === DispatchEvidence.OtherPermit) {
        savedEvidence = DispatchEvidence.AdapterReply;
      }
      const requestId = evidence === DispatchEvidence.OtherPermit
        ? otherPermitId : permitId;
      const adapter = {
        decisionId: permitId, startId: `${requestId}:tool-dispatch-started`,
        connectionId: 'installed', generation: 1, recordDigest: 'a'.repeat(64),
        reviewRevision: 1,
      };
      const uncertain = savedEvidence.endsWith('uncertain');
      const data = toolDispatchRecordedDataSchema.parse({
        conversationId: 'conversation', turnId, callId: 'approval-call',
        serverId: 'fixture', toolName: 'write', requestId, logicalRequestId: 'b'.repeat(64),
        approvalId: evidence === DispatchEvidence.OtherApproval ? otherApprovalId : approved.approvalId,
        startedAt: new Date().toISOString(), durationMs: 1,
        outcome: uncertain ? ApprovalState.Uncertain : DispatchEvidence.Sent, evidence: savedEvidence,
        ...(savedEvidence.startsWith('adapter_') ? { adapter } : {}),
      });
      await setup.append(`decision-${permitId}`, ApprovalEvent.Dispatched, data);
    }
    await setup.restartReader();
    const saved = (await setup.read()).cards[0]!;
    const savedCheck = expect(saved);
    savedCheck.toMatchObject({
      state: ApprovalState.Uncertain, canRetry: false, canDecide: false,
      toolReplied: evidence === DispatchEvidence.AdapterReply,
    });
    assert.ok(saved.uses);
    assert.equal(saved.uses.length, 1);
    assert.equal((await setup.decide('retry')).statusCode, 409);
    assert.equal(setup.received(), 0);
  } finally {
    await setup.close();
  }
}

it.each(replyEvidence)('reports tool reply evidence without allowing reuse: %s',
  reportsToolReply, approvalTimeoutMs);

/** Reject an upstream error as evidence that the call was never sent. */
async function refusesRetryWithoutProof(status: number)
{
  const setup = await approvalFixture();
  try {
    await setup.call();
    await setup.decide();
    setup.mcpReply(status, false, '{"error":"Connection refused (os error 111)"}');
    await setup.call();
    await setup.restart();
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    const responseCheck = expect((await setup.read()).cards[0]);
    responseCheck.toMatchObject({
      state: ApprovalState.Uncertain, canRetry: false,
    });
    assert.equal((await setup.decide('retry')).statusCode, 409);
    assert.equal(setup.received(), 1);
  } finally {
    await setup.close();
  }
}

it.each([503, 504])('does not grant a retry for upstream %s or error text',
  refusesRetryWithoutProof, approvalTimeoutMs);

const retryChanges = [RetryChange.Expiry, RetryChange.Turn, RetryChange.Grant] as const;

/** Recheck the approval lifetime, active turn and access before retry. */
async function refusesRetryAfterBindingEnds(change: typeof retryChanges[number])
{
  let signal: RetainedCall | undefined;

  /** Return the original call only while its bridge connection remains valid. */
  function retainedCall()
  {
    return Promise.resolve(signal);
  }
  const setup = await approvalFixture(false, retainedCall);
  try {
    await setup.call();
    await setup.decide();
    await setup.refuseMcpConnection();
    await setup.call();
    await setup.restart();
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    const { cards } = await setup.read();
    assert.equal(cards[0]?.canRetry, true);
    signal = heldRequest(cards[0].approvalId);
    if (change === RetryChange.Expiry) {
      const now = new Date(cards[0].expiresAt);
      await readApproval(setup.nats.store, 'test', cards[0].approvalId, { now });
    } else if (change === RetryChange.Turn) {
      await setup.append(conversationStream, stopRequested, {
        conversationId: 'conversation', turnId, requestedBy: 'alice',
      });
    } else {
      await setup.append(grantStream(toolRegistry, 'fixture'), 'grant.revoked', {
        resourceType: toolRegistry, resourceId: 'fixture', granteeKind: AccessRole.Member,
        granteeId: 'alice', revokedBy: ActorId.Owner,
      });
    }
    const refused = await setup.decide('retry');
    assert.equal(refused.statusCode, 409);
    assert.equal(setup.received(), 0);
  } finally {
    await setup.close();
  }
}

it.each(retryChanges)('refuses a verified retry after %s changes',
  refusesRetryAfterBindingEnds, approvalTimeoutMs);
