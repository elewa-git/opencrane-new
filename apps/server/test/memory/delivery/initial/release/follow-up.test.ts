/** @file Deliver Memory to later user messages and file replies in the same conversation. */

import '../../../../support/memory/delivery/observation/process.ts';
import '../../../../support/memory/delivery/initial/mocks.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';

import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';

import type { TurnCredentials } from '../../../../../src/chat/credentials/turn-credentials.types.ts';
import { releaseTurnCredentials } from '../../../../../src/chat/credentials/turn-credentials.ts';
import { recordReport } from '../../../../../src/chat/reports/reports.ts';
import { buildServer } from '../../../../../src/server.ts';
import { completeWelcome } from '../../../../support/onboarding/completed-welcome.ts';
import {
  bridgeContext, canary, scopeId,
} from '../../../../support/memory/delivery/initial-delivery-example.ts';
import {
  ActorId, SharedEvent, MessageField, Execution, WorkStatus,
} from '../../../../conversations/examples.ts';
import { DeliveryExample } from '../../examples.ts';
import { ContextExample } from '../../../context/examples.ts';
import { NativeTool } from '../../../tools/native-examples.ts';
import { InitialExample } from '../../../../support/memory/delivery/initial/examples.ts';
import {
  setup, options, useInitialMemory, fact,
} from '../../../../support/memory/delivery/initial/installation.ts';
import {
  chargeAccessPositions, credentialMessage, credentials,
} from '../../../../support/memory/delivery/initial/permissions.ts';

useInitialMemory();

/** Send another browser message to the existing conversation. */
async function browserFollowUp()
{
  await completeWelcome(options.store);
  const config = { ...testAuthConfig(), expectedOrgId: 'org-acme' };
  const app = buildServer(config, { chat: options });
  try {
    const session = { sub: ActorId.Alice, orgId: config.expectedOrgId };
    const first = sessionCookie(config, session);
    const url = '/api/conversations/conversation/messages';
    const firstRead = { method: 'GET' as const, url, headers: first };
    const initial = await app.inject(firstRead);
    assert.equal(initial.statusCode, 200, initial.body);
    const reloaded = sessionCookie(config, session);
    assert.notEqual(reloaded.cookie, first.cookie);
    const reloadRead = { method: 'GET' as const, url, headers: reloaded };
    const history = await app.inject(reloadRead);
    assert.equal(history.statusCode, 200, history.body);
    const origin = new URL(config.redirectUri).origin;
    const headers = { ...reloaded, origin };
    const payload = { id: randomUUID(), text: 'What is my saved preference?' };
    const messageRequest = { method: 'POST' as const, url, headers, payload };
    const posted = await app.inject(messageRequest);
    assert.equal(posted.statusCode, 200, posted.body);
    const result = appendReceiptSchema.parse(posted.json());
    const resultCheck = expect(result);
    resultCheck.toMatchObject({ status: WorkStatus.Appended });
    return payload.id;
  } finally {
    await app.close();
  }
}

/** Deliver the private facts on a later turn with or without a browser reload. */
async function loadsMemoryForFollowUp(reload: boolean)
{
  await fact();
  await credentialMessage();
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockReturnValue(performance.now());
  const firstAcknowledgement: TurnCredentials = {};
  await credentials(firstAcknowledgement);
  const firstAcknowledgementCheck = expect(firstAcknowledgement);
  firstAcknowledgementCheck.not.toHaveProperty('refused');
  const responseCheck = expect(firstAcknowledgement['initialInput']);
  responseCheck.toContain(canary);
  const completed = { conversationId: 'conversation', turnId: 'turn' };
  await setup.append(InitialExample.Conversation, 'agent.turn_completed', completed);
  const completedTurn = { ...completed, status: InitialExample.Complete };
  await turnCommand(options.store, bridgeContext, completedTurn);

  const message = { conversationId: 'conversation', authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, utterance: 'Please say hello again.' };
  let messageId: string;
  if (reload) {
    messageId = await browserFollowUp();
    // Model slower store positions while a newly opened page reads the same chat.
    chargeAccessPositions(true, 80);
  } else {
    const saved = await setup.append(InitialExample.Conversation, 'message.posted', message);
    messageId = saved.id;
  }
  const report = { conversationId: 'conversation', turnId: messageId, threadId: 'thread',
    assistantId: NativeTool.Assistant, sequence: 1, previousSequence: 0,
    type: SharedEvent.TurnStarted, executionMode: Execution.Restricted };
  await recordReport(options.store, bridgeContext, report);
  const input = { ...report, status: InitialExample.Started };
  const turn = await turnCommand(options.store, bridgeContext, input);
  assert.equal(turn?.executionMode, Execution.Restricted);
  if (!turn) {
    throw new Error('Missing admitted follow-up turn');
  }
  const acknowledgement: TurnCredentials = {};

  /** Capture the credential frame sent to the Computer. */
  function delivered(reply: TurnCredentials)
  {
    Object.assign(acknowledgement, reply);
  }
  const credentialDelivery = {
    report, binding: turn,
    acknowledgement, deliverInitial: delivered,
  };
  await releaseTurnCredentials(options, bridgeContext, setup.tokens, credentialDelivery);
  const facts = await readChatFacts(options.store, 'test', 'conversation', messageId);
  const preparation = facts.memoryContext?.status ?? InitialExample.NoPreparation;
  const acknowledgementResult = expect(acknowledgement, preparation);
  acknowledgementResult.not.toHaveProperty('refused');
  const responseCheckAgain = expect(acknowledgement['initialInput']);
  responseCheckAgain.toContain(canary);
  const memoryContextCheck = expect(facts.memoryContext);
  memoryContextCheck.toMatchObject({ initialLoaded: true,
    references: [{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }] });
}
it.each([false, true])('loads personal Memory on the same completed chat with browser reload %s',
  loadsMemoryForFollowUp);

/** Admit the next attachment on the same private conversation. */
async function fileReply(mime: string, name: string, sequence: number)
{
  const fileId = randomUUID();
  const upload = { conversationId: 'conversation', fileId, uploadedBy: ActorId.Alice, name,
    size: 5, sha256: 'a'.repeat(64), mime, objectKey: `test/conversation/${fileId}` };
  await setup.append(InitialExample.Conversation, 'file.uploaded', upload);
  const delivery = { conversationId: 'conversation', fileId, computerId: 'computer',
    sha256: upload.sha256 };
  await setup.append(InitialExample.Conversation, 'file.delivered', delivery);
  const message = { conversationId: 'conversation', authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, utterance: `Please read ${name}.` };
  const saved = await setup.append(InitialExample.Conversation, 'message.posted', message);
  const report = { conversationId: 'conversation', turnId: saved.id, threadId: 'thread',
    assistantId: NativeTool.Assistant, sequence, previousSequence: sequence - 1,
    type: SharedEvent.TurnStarted, executionMode: Execution.Restricted };
  await recordReport(options.store, bridgeContext, report);
  const input = { ...report, status: InitialExample.Started };
  const turn = await turnCommand(options.store, bridgeContext, input);
  if (!turn) {
    throw new Error('Missing admitted file turn');
  }
  const acknowledgement: TurnCredentials = {};

  /** Capture the credential frame sent to the Computer. */
  function delivered(reply: TurnCredentials)
  {
    Object.assign(acknowledgement, reply);
  }
  const credentialDelivery = {
    report, binding: turn,
    acknowledgement, deliverInitial: delivered,
  };
  await releaseTurnCredentials(options, bridgeContext, setup.tokens, credentialDelivery);
  const facts = await readChatFacts(options.store, 'test', 'conversation', saved.id);
  assert.equal(facts.memoryContext?.initialLoaded, true);
  const acknowledgementCheck = expect(acknowledgement);
  acknowledgementCheck.not.toHaveProperty('refused');
  const responseCheck = expect(acknowledgement['initialInput']);
  responseCheck.toContain(canary);
  const responseCheckAgain = expect(acknowledgement['initialInput']);
  responseCheckAgain.toContain(name);
  const completed = { conversationId: 'conversation', turnId: saved.id };
  await setup.append(InitialExample.Conversation, 'agent.turn_completed', completed);
  const completedTurn = { ...completed, status: InitialExample.Complete };
  await turnCommand(options.store, bridgeContext, completedTurn);
}

/** Deliver an image reply while the approved catalogue stays unchanged. */
async function imageReplyDuringCatalogueRenewal()
{
  await fact();
  await credentialMessage();
  const first: TurnCredentials = {};
  await credentials(first);
  const firstCheck = expect(first);
  firstCheck.not.toHaveProperty('refused');
  const completed = { conversationId: 'conversation', turnId: 'turn' };
  await setup.append(InitialExample.Conversation, 'agent.turn_completed', completed);
  const completedTurn = { ...completed, status: InitialExample.Complete };
  await turnCommand(options.store, bridgeContext, completedTurn);
  await fileReply('application/pdf', 'brief.pdf', 1);
  await fileReply('text/plain', 'notes.txt', 2);

  const policy = await readToolPolicy(options.store, 'test', DeliveryExample.Server);
  const renewal = { serverId: DeliveryExample.Server, outcome: InitialExample.Unchanged,
    schemaDigest: policy.catalogue!.schemaDigest,
    checkedAt: new Date().toISOString(), expiresAt: policy.expiresAt! };
  const append = options.store.append.bind(options.store);
  let renewed = false;

  /** Save a fresh check of the same catalogue after the load. */
  async function renewAfterLoad(command: Parameters<typeof append>[0])
  {
    // Save loading first to exercise access changes before confirmation can release Memory text.
    const result = await append(command);
    const record = memoryContextRecordedEventSchema.safeParse(command.event);
    if (!renewed && record.success && record.data.data.action === ContextExample.Loaded) {
      renewed = true;
      await setup.append(DeliveryExample.Catalogue, 'mcp.catalogue_checked', renewal);
    }
    return result;
  }
  const appendSpy = vi.spyOn(options.store, 'append');
  appendSpy.mockImplementation(renewAfterLoad);
  await fileReply('image/png', 'picture.png', 3);
  assert.equal(renewed, true);
  assert.equal(setup.received(), 0);
}
it('loads the PNG reply after PDF and text replies during an unchanged catalogue renewal',
  imageReplyDuringCatalogueRenewal);
