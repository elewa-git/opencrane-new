/** @file Read files and rejected screenshots from authorised conversation rows. */

import { z } from 'zod';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { fileUploadReceiptSchema } from '@opencrane/protocol-record-receipts';

import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { previewMedia } from './preview-media.types.ts';

/** Check the saved file id and optional scan warning without requiring an HTTP response. */
export const uploadReceipt = z.object({
  fileId: z.string(),
  scanWarning: fileUploadReceiptSchema.shape.scanWarning,
});

const screenshot = z.object({
  computerId: z.string(),
  generation: z.number(),
  capturedAt: z.string(),
  width: z.number(),
  height: z.number(),
});

const attachment = uploadReceipt.extend({
  turnId: z.optional(z.string()),
  conversationId: z.string(),
  name: z.string(),
  size: z.number(),
  mime: z.string(),
  uploadedBy: z.string(),
  screenshot: z.optional(screenshot),
});

const rejectedScreenshotSchema = z.object({
  fileId: z.string(),
  uploadedBy: z.string(),
  screenshot: z.object({ capturedAt: z.string() }),
});

/** Check the saved upload before deriving a download or text preview path. */
export function uploadedFile(row: ChatRow)
{
  if (row.type !== ConversationEvent.FileUploaded)
    return undefined;
  const parsed = attachment.safeParse(row.data);
  if (!parsed.success)
    return undefined;
  const file = parsed.data;
  const path = `uploads/${file.conversationId}/${file.fileId}/${file.name}`;
  return { ...file, path, textPath: file.mime === previewMedia.Pdf ? `${path}.md` : path };
}

/** Identify screenshot rejections separately from other file refusals. */
export function rejectedScreenshot(
  row: ChatRow,
): { fileId: string; uploadedBy: string; capturedAt: string } | undefined
{
  if (row.type !== ConversationEvent.FileRejected)
    return undefined;
  const parsed = rejectedScreenshotSchema.safeParse(row.data);
  if (!parsed.success)
    return undefined;
  return { fileId: parsed.data.fileId, uploadedBy: parsed.data.uploadedBy,
    capturedAt: parsed.data.screenshot.capturedAt };
}

/** Collect the rejected captures that can no longer appear as pending. */
export function rejectedScreenshotIds(rows: ChatRow[]): string[]
{
  const ids: string[] = [];
  for (const row of rows) {
    const rejected = rejectedScreenshot(row);
    if (rejected)
      ids.push(rejected.fileId);
  }
  return ids;
}
