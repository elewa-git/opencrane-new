/** @file Check permission before a private Recall grant reaches a Computer. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/observation/socket.ts';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, onTestFinished, vi } from 'vitest';
import type { Data } from 'ws';

import { memoryRecallTool as recallTool } from '@opencrane/events-memory-catalogue';
import { losslessJson } from '@opencrane/events-json';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { grantStream } from '@opencrane/authz/members';
import { catalogueEvidence, toolEvidence } from '@opencrane/models-runtime-fixture/catalogue';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { EventPayload } from '@opencrane/events-definitions/types';

import {
  preflightFixture,
} from '../../../../../computer/test/recall/private-recall-preflight-fixture.ts';
import {
  privateToolOffer,
} from '../../../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';
import { ActorId, GrantResource, MessageField, Execution } from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { correction, removal } from '../../withdrawal/examples.ts';
import { PollExample, PollTiming } from '../../../support/memory/delivery/polling/examples.ts';
import {
  deployment, nats, computer, link, readMessage, append, useDelivery,
  observeFrames,
} from '../../../support/memory/delivery/polling/installation.ts';
import { changed } from '../../../support/memory/delivery/polling/turns.ts';

useDelivery();

/** Start a separate turn whose private input depends on Recall discovery. */
async function prepareRecallTurn()
{
  computer.finish(PollExample.Thread);

  /** Wait until the preceding turn has finished. */
  async function ended()
  {
    const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
    assert.equal(facts.turnEnded, true);
  }
  await vi.waitFor(ended);
  const native = await preflightFixture();
  onTestFinished(native.close);
  computer.driver.privateSession = native.openCurrent;
  Object.assign(computer.driver, native.driver);
  const gateIdentity = { verifier: computer.issuer.jwks.keys[0], issuer: 'fixture',
    silo: 'test', computer: 'computer', assistant: NativeTool.Assistant, generation: 1, podUid: 'pod' };

  /** Sign a credential for the selected private input. */
  function credential()
  {
    return { value: 'test', expiresAt: Date.now() + PollTiming.PassLifetimeMs, gateIdentity };
  }
  computer.driver.credential = credential;
  const definition = JSON.stringify(recallTool);
  const revision = losslessJson(definition).digest;
  const metadata = { name: NativeTool.Recall, reviewed: true, costCents: 0 };
  const tool = { ...toolEvidence(metadata), definition, revision };
  const catalogue = catalogueEvidence([tool]);
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + PollTiming.CatalogueLifetimeMs).toISOString();
  const discovered = { serverId: DeliveryExample.Server, connectionId: 'server',
    accountMode: NativeTool.NoAccount,
    checkedAt, expiresAt, serverInfo: { name: 'OpenCrane memory', version: '1' }, ...catalogue };
  await append(DeliveryExample.Catalogue, 'mcp.server_discovered', discovered);
  const policy = await readToolPolicy(nats.store, 'test', DeliveryExample.Server);
  const choice = { name: NativeTool.Recall, revision, reviewDigest: toolReviewDigest(tool),
    mode: NativeTool.Allow };
  const reviewed = { serverId: DeliveryExample.Server, catalogueDigest: catalogue.schemaDigest,
    connectionId: 'server', accountMode: NativeTool.NoAccount, policyRevision: policy.policyRevision,
    reviewedBy: ActorId.Alice, tools: [choice] };
  await append(DeliveryExample.Catalogue, PollExample.Reviewed, reviewed);
  const published = { serverId: DeliveryExample.Server, publishedBy: ActorId.Alice };
  await append(DeliveryExample.Catalogue, 'mcp.server_published', published);
  const message = { conversationId: ContextExample.ChatId, authorId: ActorId.Alice,
    authorKind: MessageField.Human,
    contentType: MessageField.Text, utterance: 'Recall my fact' };
  await append(DeliveryExample.Conversation, 'message.posted', message, 'recall-turn');
  const started = { conversationId: ContextExample.ChatId, turnId: 'recall-turn', requesterId: ActorId.Alice,
    assistantId: NativeTool.Assistant, computerId: 'computer', threadId: 'returned-native-1',
    task: 'chat_turn', executionMode: Execution.Restricted };
  await append('computer-assistant', 'computer.turn_started', started);
  const tools = privateToolOffer(NativeTool.Recall);
  const turn = { type: ContextExample.TurnId, id: 'recall-turn', conversationId: ContextExample.ChatId,
    requesterId: ActorId.Alice,
    assistantId: NativeTool.Assistant, executionMode: Execution.Restricted,
      text: 'Preparing private input', token: 'preparing',
    expiresAt: Date.now() + PollTiming.TurnLifetimeMs, tools };
  const baseFrame = { ...turn, tools: undefined };
  const recall = { requesterId: ActorId.Alice, expiresAt: turn.expiresAt,
    baseMessageBytes: Buffer.byteLength(JSON.stringify(baseFrame)) };
  const delivery = { turnId: turn.id, sentAt: performance.now(), tools, recall };
  link.sentTurns.set(ContextExample.ChatId, delivery);
  const sent: ReturnType<typeof readMessage>[] = [];
  const originalSend = link.socket.send.bind(link.socket);

  /** Record the complete bridge frame before sending it to the Computer. */
  function send(data: Data)
  {
    if (typeof data === 'string') {
      sent.push(readMessage(data));
    }
    originalSend(data);
  }
  const sendSpy = observeFrames(link.socket);
  sendSpy.mockImplementation(send);
  return { native, turn, sent };
}

/** Finish tool discovery before releasing a grant or private input. */
async function discoversBeforePrivateDispatch()
{
  const test = await prepareRecallTurn();
  test.native.pauseDiscovery();
  link.socket.send(JSON.stringify(test.turn));

  /** Confirm that the Computer has started discovery without starting private work. */
  function discovering()
  {
    assert.equal(link.rejection, undefined);

    /** Recognise a negative reply during preparation. */
    function refused(frame: ReturnType<typeof readMessage>)
    {
      return typeof frame['refused'] === 'string';
    }
    assert.equal(test.sent.find(refused)?.['refused'], undefined);
    const receivedCheck = expect(test.native.received);
    receivedCheck.toContain('mcpServerStatus/list');
  }
  await vi.waitFor(discovering, { timeout: PollTiming.ReplyTimeoutMs });
  const receivedCheck = expect(test.native.received);
  receivedCheck.not.toContain('turn/start');
  assert.equal(computer.grants.has('returned-native-1'), false);

  /** Identify the request that loads Recall for the turn. */
  function isLoad(frame: ReturnType<typeof readMessage>)
  {
    return frame['type'] === PollExample.RecallLoad;
  }
  assert.equal(test.sent.filter(isLoad).length, 1);
  test.native.resume();

  /** Wait for a successful native start after discovery. */
  function dispatched()
  {

    /** Recognise a negative reply during preparation. */
    function refused(frame: ReturnType<typeof readMessage>)
    {
      return typeof frame['refused'] === 'string';
    }
    assert.equal(test.sent.find(refused)?.['refused'], undefined);
    const receivedCheck = expect(test.native.received);
    receivedCheck.toContain('turn/start');
  }
  await vi.waitFor(dispatched, { timeout: PollTiming.ReplyTimeoutMs });
  await link.settled();
  assert.equal(computer.grants.has('returned-native-1'), true);
  assert.equal(test.native.mcp.size, 1);
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, 'recall-turn');
  assert.equal(facts.memoryContext?.initialLoaded, true);
  const receivedBeforeRenewal = [...test.native.received];
  const sentBeforeRenewal = test.sent.length;
  const result = await computer.channel.renew('returned-native-1');
  assert.equal(result, undefined);
  await link.settled();
  const renewalFrames = test.sent.slice(sentBeforeRenewal);
  assert.equal(renewalFrames.length, 1);
  const responseCheck = expect(renewalFrames[0]);
  responseCheck.toMatchObject({ type: ContextExample.Acknowledged });
  const responseCheckAgain = expect(renewalFrames[0]?.['token']);
  responseCheckAgain.toEqual(expect.any(String));
  const renewal = expect(renewalFrames[0]);
  renewal.not.toHaveProperty('initialInput');
  renewal.not.toHaveProperty('refused');
  assert.equal(computer.grants.has('returned-native-1'), true);
  const receivedCheckAgain = expect(test.native.received);
  receivedCheckAgain.toEqual(receivedBeforeRenewal);
  assert.equal(test.native.mcp.size, 1);
  const renewed = await readChatFacts(nats.store, 'test', ContextExample.ChatId, 'recall-turn');
  const memoryContextCheck = expect(renewed.memoryContext);
  memoryContextCheck.toEqual(facts.memoryContext);
}
it('loads recall before private dispatch and renews without repeating discovery or input',
  discoversBeforePrivateDispatch);

const recallRenewalWithdrawals = [correction, removal, DeliveryExample.Removal, 'Stop'] as const;

/** Revoke renewal after a saved change affects a loaded fact. */
async function refusesRecallRenewal(change: typeof recallRenewalWithdrawals[number])
{
  const test = await prepareRecallTurn();
  link.socket.send(JSON.stringify(test.turn));

  /** Wait for a successful native start after discovery. */
  function dispatched()
  {
    const receivedCheck = expect(test.native.received);
    receivedCheck.toContain('turn/start');
  }
  await vi.waitFor(dispatched, { timeout: PollTiming.ReplyTimeoutMs });
  const result = await computer.channel.renew('returned-native-1');
  assert.equal(result, undefined);
  if (change === correction || change === removal) {
    await changed(change);
  } else if (change === DeliveryExample.Removal) {
    const removed = { memberId: ActorId.Alice, removedBy: ActorId.Owner };
    await append('member-alice', 'member.removed', removed);
  } else {
    const stopped = { conversationId: ContextExample.ChatId, turnId: 'recall-turn',
      requestedBy: ActorId.Alice };
    await append(DeliveryExample.Conversation, 'agent.turn_stop_requested', stopped);
  }
  // Leave the withdrawal reaction idle to prove renewal checks the saved change itself.
  const sentBeforeRenewal = test.sent.length;
  const receivedBeforeRenewal = [...test.native.received];
  const denied = expect(computer.channel.renew('returned-native-1'));
  await denied.rejects.toThrow();
  await link.settled();
  const renewalFrames = test.sent.slice(sentBeforeRenewal);
  assert.equal(renewalFrames.length, 1);
  const responseCheck = expect(renewalFrames[0]);
  responseCheck.toMatchObject({ type: ContextExample.Acknowledged });
  const responseCheckAgain = expect(renewalFrames[0]?.['refused']);
  responseCheckAgain.toEqual(expect.any(String));
  const refusal = expect(renewalFrames[0]);
  refusal.not.toHaveProperty('token');
  refusal.not.toHaveProperty('initialInput');
  const receivedCheck = expect(test.native.received);
  receivedCheck.toEqual(receivedBeforeRenewal);
}
it.each(recallRenewalWithdrawals)('refuses recall grant renewal after saved %s',
  refusesRecallRenewal);

const recallWithdrawals = [
  [DeliveryExample.Removal, 'member-alice', 'member.removed', { memberId: ActorId.Alice,
    removedBy: ActorId.Owner }],
  ['grant', grantStream(GrantResource.ToolServer, DeliveryExample.Server), 'grant.revoked', {
    resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
      granteeKind: NativeTool.Assistant,
    granteeId: NativeTool.Assistant, revokedBy: ActorId.Alice,
  }],
  ['policy', DeliveryExample.Catalogue, 'mcp.server_unpublished', {
    serverId: DeliveryExample.Server, unpublishedBy: ActorId.Alice,
  }],
  ['replacement', 'computer-assistant', 'computer.ready', {
    assistantId: NativeTool.Assistant, computerId: 'computer', generation: 2, podUid: 'replacement',
  }],
  ['closure', DeliveryExample.Conversation, 'conversation.closed', {
    conversationId: ContextExample.ChatId, closedBy: ActorId.Alice,
  }],
  ['Stop', DeliveryExample.Conversation, 'agent.turn_stop_requested', {
    conversationId: ContextExample.ChatId, turnId: 'recall-turn', requestedBy: ActorId.Alice,
  }],
] as const;

/** Withhold private input when a change lands during discovery. */
async function refusesRecallWithdrawal(_name: string, subject: string, type: string, data: EventPayload)
{
  const test = await prepareRecallTurn();
  test.native.pauseDiscovery();
  link.socket.send(JSON.stringify(test.turn));

  /** Confirm that the Computer has started discovery without starting private work. */
  function discovering()
  {
    const receivedCheck = expect(test.native.received);
  receivedCheck.toContain('mcpServerStatus/list');
  }
  await vi.waitFor(discovering, { timeout: PollTiming.ReplyTimeoutMs });
  await append(subject, type, data);
  test.native.resume();

  /** Recognise a negative reply during preparation. */
  function refused()
  {

    /** Find the negative acknowledgement for this private request. */
    function isRefusal(frame: ReturnType<typeof readMessage>)
    {
      return typeof frame['refused'] === 'string';
    }
    assert.notEqual(test.sent.find(isRefusal), undefined);
  }
  await vi.waitFor(refused, { timeout: PollTiming.ReplyTimeoutMs });
  await link.settled();
  const receivedCheck = expect(test.native.received);
  receivedCheck.not.toContain('turn/start');
  assert.equal(computer.grants.has('returned-native-1'), false);
}
it.each(recallWithdrawals)('withholds private input and credentials after saved %s during discovery',
  refusesRecallWithdrawal);

/** Abandon a lost discovery reply without repeating the request. */
async function refusesLostRecall()
{
  const test = await prepareRecallTurn();
  test.native.dropReloadReply();
  link.socket.send(JSON.stringify(test.turn));

  /** Recognise a negative reply during preparation. */
  function refused()
  {
    const receivedCheck = expect(test.native.received);
    receivedCheck.toContain('config/mcpServer/reload');
    assert.equal(test.native.mcp.size, 0);
  }
  await vi.waitFor(refused, { timeout: PollTiming.ReplyTimeoutMs });
  await link.settled();
  const receivedCheck = expect(test.native.received);
  receivedCheck.not.toContain('turn/start');
  assert.equal(computer.grants.has('returned-native-1'), false);

  /** Identify the request that loads Recall for the turn. */
  function isLoad(frame: ReturnType<typeof readMessage>)
  {
    return frame['type'] === PollExample.RecallLoad;
  }
  assert.equal(test.sent.filter(isLoad).length, 1);
}
it('abandons a lost recall discovery reply without resending or releasing a grant', refusesLostRecall);

/** Keep slow discovery outside the short access check. */
async function preparesSlowRecallBeforeAccess()
{
  const test = await prepareRecallTurn();
  let loadedProbes = 0;

  /** Delay only the first probe after the context is loaded. */
  async function slowQualification()
  {
    const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, 'recall-turn');
    if (facts.memoryContext?.initialLoaded)
      loadedProbes++;
    // Delay recall confirmation after Memory loads, before the credential check starts.
    if (loadedProbes === 1) {
      await delay(PollTiming.PastAccessDeadlineMs);
    }
  }
  deployment.observe(slowQualification);
  link.socket.send(JSON.stringify(test.turn));

  /** Wait for a successful native start after discovery. */
  function dispatched()
  {

    /** Recognise a negative reply during preparation. */
    function refused(frame: ReturnType<typeof readMessage>)
    {
      return typeof frame['refused'] === 'string';
    }
    assert.equal(test.sent.find(refused)?.['refused'], undefined);
    const receivedCheck = expect(test.native.received);
    receivedCheck.toContain('turn/start');
  }
  await vi.waitFor(dispatched, { timeout: PollTiming.ReplyTimeoutMs });
  assert.ok(loadedProbes >= 1);
  assert.equal(computer.grants.has('returned-native-1'), true);
}
it('finishes slow recall confirmation before starting the short credential access check',
  preparesSlowRecallBeforeAccess);
