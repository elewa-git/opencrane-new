/** @file Create a side conversation with an invitation, a review and a downloadable file. */

import type { z } from 'zod';
import { Readable } from 'node:stream';
import { vi } from 'vitest';

import type { sharedChildConversationSchema } from '@opencrane/events-conversations-membership/children';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import { auditTrail } from '@opencrane/projections-audit-history';
import { conversations } from '@opencrane/projections-conversations-feed';
import { files } from '@opencrane/projections-files';
import { sha256Hex } from '@opencrane/events-digest';

import {
  ActorId, AssistantKind, SessionContext, SharedEvent, MessageField,
} from '../../../conversations/examples.ts';
import {
  ChatStream, Conversation, ChatAccess,
} from '../../../conversations/children/wire-examples.ts';
import { fileUploaded, reviewedWork } from './examples.ts';
import { fixture } from './installation.ts';

type Fixture = Awaited<ReturnType<typeof fixture>>;

/** Open a side conversation from a parent message and track its creation. */
export async function childSession(context: Fixture, conversationId: string = Conversation.Child,
  seedRecordsBeforeCreation = false)
{
  const parentData = { conversationId: Conversation.Parent, createdBy: ActorId.Alice, mode: ChatAccess.Group,
    participantIds: [ActorId.Alice, ActorId.Bob] };
  const parent = await context.append(ChatStream.Parent, SharedEvent.ConversationCreated, parentData);
  const parentJoinPosition = await context.nats.store.head(ChatStream.Parent);
  const teamData = { teamId: 'child-team', name: 'Child assistant', createdBy: ActorId.Alice };
  await context.append(ChatStream.ChildTeam, 'team.created', teamData);
  const assistantData = { assistantId: 'child-assistant', kind: AssistantKind.Team, ownerId: 'child-team',
    payingGroupId: 'child-team' };
  await context.append('assistant-child-assistant', SharedEvent.AssistantCreated, assistantData);

  if (seedRecordsBeforeCreation) {
    await seedChildRecordsBeforeCreation(context, conversationId);
  }
  type SharedChat = z.input<typeof sharedChildConversationSchema>;
  const initialJoins: SharedChat['initialJoins'] = [];
  for (const participantId of [ActorId.Alice, ActorId.Bob]) {
    const join = { participantId, parentJoinEventId: parent.id, parentJoinPosition };
    initialJoins.push(join);
  }
  const childData = {
    conversationId, createdBy: ActorId.Alice, mode: SessionContext.Agent, contextKind: SessionContext.Child,
    assistantId: 'child-assistant', payingGroupId: 'child-team', initialJoins,
    origin: { parentConversationId: Conversation.Parent, sourceMessageId: 'hidden-source',
      sourcePosition: parentJoinPosition + 1, intentEventId: 'hidden-intent',
      intentPosition: parentJoinPosition + 2, requestId: 'hidden-request',
      firstInputId: 'hidden-input' },
  };
  const creation = await context.append(`conversation-${conversationId}`,
    SharedEvent.ConversationCreated, childData);
  const encrypted = ({ utterance: 'Hello shared history' });
  const messageData = { conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, ...encrypted };
  await context.append(`conversation-${conversationId}`, SharedEvent.MessagePosted, messageData, false);
  await context.runner.run(conversations);
  return creation;
}

/** Save an approval before the side conversation begins. */
async function seedChildRecordsBeforeCreation(context: Fixture, conversationId: string)
{
  await seedChildApproval(context, conversationId, 'b'.repeat(64));
  await context.runner.run(auditTrail);
}

/** Put hidden messages and files before the first visible event. */
export async function seedEarlierChildProjectionRows(context: Fixture, position: number)
{
  // Keep earlier child rows at a real event position while the child stream starts with creation.
  const messageText = ({ utterance: 'Earlier shared child message' });
  const messageData = { conversationId: Conversation.Child, authorId: ActorId.Alice,
    authorKind: MessageField.Human,
    contentType: MessageField.Text, ...messageText };
  await context.db.query(
    `INSERT INTO conversation_feed
      (silo, conversation_id, position, event_id, type, data, time)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    ['test', Conversation.Child, position, 'before-creation-message', SharedEvent.MessagePosted,
      JSON.stringify(messageData), '2026-10-12T00:00:00.000Z']);
  const file = { conversationId: Conversation.Child, fileId: 'before-creation', uploadedBy: ActorId.Alice,
    name: 'shared.png', size: 4, sha256: 'a'.repeat(64), mime: 'image/png',
    objectKey: 'test/child/before-creation', screenshot: { computerId: 'desktop',
      generation: 1, width: 2, height: 2, capturedAt: '2026-10-12T00:00:00.000Z' } };
  await context.db.query(
    `INSERT INTO conversation_files
      (silo, conversation_id, file_id, position, data, status)
      VALUES ($1,$2,$3,$4,$5,$6)`,
    ['test', Conversation.Child, file.fileId, position, JSON.stringify(file), 'uploaded']);
}

/** Save a tool review with a private destination for the original requester. */
export async function seedChildApproval(context: Fixture, conversationId: string, approvalId: string)
{
  const example = getEventDefinition('tool.approval_requested')?.example;
  const saved = toolApprovalRequestedDataSchema.parse(example);
  const reviewText = JSON.stringify({ action: reviewedWork, tool: 'write',
    target: 'private-target', data: 'private-arguments', destination: 'private-destination',
    account: 'private-profile', consequence: 'Save the report' });
  const encrypted = ({ review: reviewText });
  const reviewDigest = sha256Hex(reviewText);
  const request = { ...saved, conversationId, assistantId: 'child-assistant', approvalId,
    requesterId: ActorId.Bob, ...encrypted, reviewDigest };
  await context.append(`approval-${approvalId}`, 'tool.approval_requested', request, false);
}

/** Give the invited reader a real file path to verify or lose. */
export async function seedReadableScreenshot(context: Fixture, conversationId: string = Conversation.Child)
{
  const screenshot = { computerId: 'desktop', generation: 1, width: 2, height: 2,
    capturedAt: '2026-10-12T00:00:00.000Z' };
  const file = { conversationId, fileId: 'bob-readable', uploadedBy: ActorId.Alice,
    name: 'shared.png', size: 4, sha256: 'a'.repeat(64), mime: 'image/png',
    objectKey: `test/${conversationId}/bob-readable`, screenshot };
  await context.append(`conversation-${conversationId}`, fileUploaded, file, false);
  await context.runner.run(files);

  /** Return only the file bytes supplied by this isolated test. */
  function downloadScreenshot()
  {
    return Promise.resolve(Readable.from([Buffer.from('PNG!')]));
  }
  const download = vi.spyOn(context.objects, 'getObject');
  download.mockImplementation(downloadScreenshot);
  return `files/view?path=${encodeURIComponent(
    `uploads/${conversationId}/bob-readable/shared.png`)}`;
}
