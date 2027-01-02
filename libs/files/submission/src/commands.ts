/** @file Check upload permissions and match repeated submissions to their saved files. */

import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { TeamMembershipEvent, changesTeamMembership } from '@opencrane/events-people-membership';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { fileDeliveredDataSchema, fileUploadedDataSchema } from '@opencrane/events-files';
import { FileEventType } from '@opencrane/events-files/names';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import { participation } from '@opencrane/conversations-participation';
import { ParticipationRefused } from '@opencrane/conversations-participation/refusals';
import { chatMembership } from '@opencrane/conversations-participation/membership';
import { chatHistory } from '@opencrane/conversations-writes';
import { FileRefusal, FileRefusalKind, parseFileInput } from '@opencrane/files/refusals';

import type { FileAccess, FileCommand } from './options.types.ts';

const assistantFields = sessionAssistantSchema.pick({ kind: true, ownerId: true });
const fileAssistantSchema = assistantFields.extend({ kind: z.string() });
const memberDetails = z.object({ memberId: z.string() });
const fileContext = z.object({
  conversationId: z.string(),
  screenshot: fileUploadedDataSchema.shape.screenshot,
});

/** Check the saved session and current membership before allowing file access. */
export async function ownConversation(
  store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string,
  conversationId: string,
  memberId: string,
  access: FileAccess = {},
)
{
  let { allowParticipant = false } = access;
  const { uploading = false } = access;
  const rows = await chatHistory(store, silo, conversationId);
  await verifyCurrentMember(store, silo, memberId);
  const created = findEventOfType(rows, 'conversation.created');
  const data = conversationCreatedDataSchema.parse(created?.event.data);
  if (data.mode !== 'agent_session') {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  const event = await creationEvent(store, silo, `assistant-${data.assistantId}`,
    'assistant.created');
  const assistant = fileAssistantSchema.parse(event.data);
  const configuration = sessionConfiguration({ conversation: data, assistantKind: assistant.kind,
    memoryEnabled: false });
  if (assistant.kind === 'team') {
    await requireTeamSession(store, silo, assistant.ownerId, data.createdBy, memberId);
    if (uploading && !configuration.uploads) throw new FileRefusal(FileRefusalKind.SharedWorkspace);
    allowParticipant = false;
  }
  try {
    await participation(store, silo, conversationId, memberId, rows);
  } catch (error) {
    if (!(error instanceof ParticipationRefused)) throw error;
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  const allowed = allowParticipant || data.createdBy === memberId;
  const closed = findEventOfType(rows, 'conversation.closed');
  if (!allowed || closed) {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  return rows;
}

/** Require the creator to remain a member of the team in this silo. */
async function requireTeamSession(store: Pick<EventStore, 'readStream'>, silo: string,
  groupId: string, creatorId: string, memberId: string) {
  if (creatorId !== memberId) throw new FileRefusal(FileRefusalKind.Conversation);
  let member = false;
  for await (const row of store.readStream(`team-${groupId}`)) {
    if (row.event.silo !== silo) throw new FileRefusal(FileRefusalKind.Conversation);
    if (!changesTeamMembership(row.event.type)) {
      continue;
    }
    const membership = memberDetails.parse(row.event.data);
    if (membership.memberId === memberId) {
      member = row.event.type === TeamMembershipEvent.Added;
    }
  }
  if (!member) throw new FileRefusal(FileRefusalKind.Conversation);
}

/** Refuse an inactive member and preserve the cause of a participation refusal. */
async function verifyCurrentMember(
  store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string,
  memberId: string,
) {
  let active: boolean;
  try {
    active = await chatMembership(store, silo, memberId);
  } catch (error) {
    if (!(error instanceof ParticipationRefused)) {
      throw error;
    }
    const cause = { cause: error };
    throw new FileRefusal(FileRefusalKind.Conversation, cause);
  }
  if (!active) {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
}

/** Use the first matching event in conversation order. */
function findEventOfType(rows: StoredEvent[], type: string) {
  for (const row of rows) {
    if (row.event.type === type) {
      return row;
    }
  }
  return undefined;
}

/** Only writes one conditional append. Storage and delivery are IO reactions. */
export async function fileCommand(
  store: Pick<EventStore, 'readStream' | 'append' | 'clock'>,
  command: FileCommand,
) {
  const { silo, memberId, eventId, type, value, checkAccess } = command;
  const definition = getEventDefinition(type)!;
  const checked = definition.dataSchema.safeParse(value);
  const data = parseFileInput(checked);
  const context = fileContext.parse(data);
  const { conversationId, screenshot } = context;
  if (screenshot !== undefined && !checkAccess) {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  const access = { allowParticipant: type === FileEventType.Delivered, uploading: true };
  const rows = screenshot !== undefined
    ? await chatHistory(store, silo, conversationId)
    : await ownConversation(store, silo, conversationId, memberId, access);
  if (type === FileEventType.Delivered) {
    verifyDelivery(rows, data, memberId);
  }
  const previous = findEventById(rows, eventId);
  if (previous) {
    return savedReceipt(previous, command, data);
  }
  const event = serverEvent({
    id: eventId,
    commandId: eventId,
    silo,
    subject: `conversation-${context.conversationId}`,
    type,
    data,
    principal: { kind: 'human' as const, id: memberId },
  });
  const expectedSequence = rows.at(-1)?.sequence ?? 0;
  const append = { expectedSequence, event };
  // Recheck after loading history. The store also binds this check to the publish.
  const result = checkAccess
    ? await store.append({ ...append, checkAccess, historyChecked: true,
      deadline: store.clock.now() + 2000 })
    : await store.append(append);
  if (result.status !== AppendStatus.Appended) {
    return result;
  }
  // Two scans can finish on opposite sides of an update. Use the committed receipt.
  const savedRows = await chatHistory(store, silo, conversationId);
  const saved = findEventById(savedRows, eventId);
  if (!saved) throw new FileRefusal(FileRefusalKind.ReusedId);
  return savedReceipt(saved, command, data);
}

/** Recognise an earlier attempt before appending the command again. */
function findEventById(rows: StoredEvent[], eventId: string) {
  for (const row of rows) {
    if (row.event.id === eventId) {
      return row;
    }
  }
  return undefined;
}

const uploadSource = fileUploadedDataSchema.omit({
  mime: true, objectKey: true, scanWarning: true,
}).strip();
type UploadSource = z.infer<typeof uploadSource>;

/** Bind a retry to its member, conversation, exact bytes and original source. */
export function verifySavedUpload(previous: StoredEvent, expected: UploadSource) {
  const { event } = previous;
  if (event.type !== FileEventType.Uploaded && event.type !== FileEventType.Rejected) {
    throw new FileRefusal(FileRefusalKind.ReusedId);
  }
  const saved = uploadSource.parse(event.data);
  if (event.principal?.id !== expected.uploadedBy || !isDeepStrictEqual(saved, expected)) {
    throw new FileRefusal(FileRefusalKind.ReusedId);
  }
  if (event.type === FileEventType.Rejected)
    return undefined;
  const file = fileUploadedDataSchema.parse(event.data);
  if (file.scanWarning && (file.turnId !== undefined || file.screenshot !== undefined)) {
    throw new FileRefusal(FileRefusalKind.ReusedId);
  }
  return file;
}

/** Return the saved warning even if a concurrent scan used a different list. */
function savedReceipt(previous: StoredEvent, command: FileCommand, data: EventPayload)
{
  const { event, sequence } = previous;
  if (event.type !== command.type || event.principal?.id !== command.memberId) {
    throw new FileRefusal(FileRefusalKind.ReusedId);
  }
  const receipt = { status: AppendStatus.Appended, sequence } as const;
  if (event.type === FileEventType.Uploaded) {
    const input = fileUploadedDataSchema.parse(data);
    const file = verifySavedUpload(previous, uploadSource.parse(input));
    if (!file || file.mime !== input.mime || file.objectKey !== input.objectKey) {
      throw new FileRefusal(FileRefusalKind.ReusedId);
    }
    if (file.scanWarning) return { ...receipt, scanWarning: file.scanWarning };
    return receipt;
  }
  if (!isDeepStrictEqual(event.data, data)) throw new FileRefusal(FileRefusalKind.ReusedId);
  return receipt;
}

/** Bind delivery to the exact bytes and member recorded by the upload. */
function verifyDelivery(rows: StoredEvent[], data: EventPayload, memberId: string)
{
  const delivery = fileDeliveredDataSchema.parse(data);
  let upload: z.infer<typeof fileUploadedDataSchema> | undefined;
  for (const row of rows) {
    if (row.event.type !== FileEventType.Uploaded) {
      continue;
    }
    const file = fileUploadedDataSchema.parse(row.event.data);
    if (file.fileId === delivery.fileId) {
      upload = file;
      break;
    }
  }
  if (!upload || upload.sha256 !== delivery.sha256 || upload.uploadedBy !== memberId) {
    throw new FileRefusal(FileRefusalKind.Delivery);
  }
}
