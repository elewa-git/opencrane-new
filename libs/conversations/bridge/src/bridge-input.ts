/** @file Choose the next message and its permitted uploads for the Computer handling this chat. */
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { fileDeliveredDataSchema, fileUploadedDataSchema } from '@opencrane/events-files';
import { FileEventType } from '@opencrane/events-files/names';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import type { SessionConfiguration } from '@opencrane/events-conversations-session/types';
import { z } from 'zod';
import type { ExecutionMode } from '@opencrane/conversations-admission/types';
import type { AgentSession, ChatRows, Upload } from './bridge-input.types.ts';

/** Ask the Computer to start one turn from a saved message. */
export const startTurnFrame = 'turn';

/** Read the turn reference when checking whether a message has already been handled. */
export const turnIdData = z.object({ turnId: z.string() });

/** Skip finished and budget-stopped turns. Ordinary Stop still has to reach a running turn. */
export function pendingMessage(rows: ChatRows) {
  const completed = new Set<string>();
  const started = new Set<string>();
  const stopped = new Set<string>();
  const budgetStopped = new Set<string>();
  for (const row of rows) {
    if (['agent.turn_completed', 'agent.turn_failed'].includes(row.event.type)) {
      completed.add(turnIdData.parse(row.event.data).turnId);
    }
    if (row.event.type === 'agent.turn_started') {
      started.add(turnIdData.parse(row.event.data).turnId);
    }
    if (row.event.type === 'agent.turn_stop_requested') {
      const stop = agentTurnStopRequestedDataSchema.parse(row.event.data);
      stopped.add(stop.turnId);
      if ('reason' in stop) budgetStopped.add(stop.turnId);
    }
  }
  /** Keep the first eligible message in the original conversation order. */
  function isPending(row: ChatRows[number]) {
    return row.event.type === 'message.posted' && !completed.has(row.event.id) &&
      !budgetStopped.has(row.event.id) &&
      (!stopped.has(row.event.id) || started.has(row.event.id));
  }
  return rows.find(isPending);
}

/** Only a receipt from the selected computer can remove an upload from its queue. */
export function pendingUploads(rows: ChatRows, uploads: Upload[], computerId: string) {
  const acknowledged = new Set<string>();
  for (const row of rows) {
    if (row.event.type !== FileEventType.Delivered)
      continue;
    const delivery = fileDeliveredDataSchema.parse(row.event.data);
    if (delivery.computerId === computerId) acknowledged.add(delivery.fileId);
  }
  /** Leave a file available until this computer has acknowledged it. */
  function notDelivered(file: Upload) {
    return !acknowledged.has(file.fileId);
  }
  return uploads.filter(notDelivered);
}

/** Include only selected files that were already available when the member posted. */
function attachmentsBefore(
  rows: ChatRows, uploads: Upload[], sequence: number, attachmentIds?: string[],
) {
  const available = new Set<string>();
  for (const upload of uploads) available.add(upload.fileId);
  const requested = attachmentIds ? new Set(attachmentIds) : undefined;
  const attachments: { fileId: string; name: string; mime: string }[] = [];
  for (const row of rows) {
    if (row.event.type !== FileEventType.Uploaded || row.sequence >= sequence)
      continue;
    const file = fileUploadedDataSchema.parse(row.event.data);
    if (!available.has(file.fileId)) continue;
    if (requested && !requested.has(file.fileId)) continue;
    attachments.push({ fileId: file.fileId, name: file.name, mime: file.mime });
  }
  return attachments;
}

/** Use the saved sender and session rules to prepare this turn before signing its pass. */
export function turnMessage(conversation: AgentSession, rows: ChatRows,
  uploads: Upload[], message: ChatRows[number], executionMode: ExecutionMode) {
  const posted = messagePostedDataSchema.parse(message.event.data);
  const configuration = sessionConfiguration({ conversation, requestedMode: executionMode,
    assistantKind: conversation.assistantKind, memoryEnabled: executionMode === 'restricted' });
  const attachments = configuration.attachments
    ? attachmentsBefore(rows, uploads, message.sequence, posted.attachmentIds) : [];
  const requester = z.object({ authorId: z.string() }).parse(message.event.data);
  const text = conversationUtteranceSchema.parse(message.event.data);
  const turn = { type: startTurnFrame, id: message.event.id, conversationId: conversation.conversationId,
    requesterId: requester.authorId, assistantId: conversation.assistantId, text, executionMode,
    attachments: attachments.slice(-100), omittedAttachments: Math.max(0, attachments.length - 100),
    token: 'preparing', expiresAt: Date.now() + 120_000 };
  if (configuration.sharingClass) {
    return { ...turn, sharingClass: configuration.sharingClass };
  }
  return turn;
}

/** Exclude assistant output and sessions that cannot use saved uploads. */
export function conversationUploads(rows: ChatRows, uploadsAllowed: SessionConfiguration['uploads']) {
  // Keep old team uploads off the shared disk and out of every new turn's input.
  if (!uploadsAllowed) return [];
  const uploads = rows.filter(isUpload);
  /** An assistant output belongs to its own turn. */
  function isUpload(row: typeof rows[number])
  {
    if (row.event.type !== FileEventType.Uploaded)
      return false;
    const upload = fileUploadedDataSchema.parse(row.event.data);
    return !upload.turnId;
  }
  /** Check the complete upload contract before using its file details. */
  function uploadedFile(row: typeof rows[number]) {
    return fileUploadedDataSchema.parse(row.event.data);
  }
  return uploads.map(uploadedFile);
}
