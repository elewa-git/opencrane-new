import { z } from 'zod';
import { appendReceiptSchema, fileUploadReceiptSchema } from '@opencrane/protocol-record-receipts';
import type { WorkspaceMessageCapture } from './workspace-message.types';

const attachments = z.array(z.string());
const messageFields = {
  id: z.string(),
  text: z.string(),
  attachmentIds: attachments.optional(),
};
const message = z.object(messageFields);

/** Read the message sent by the workspace while retaining extra options for assertions. */
export const messageCommand = message.catchall(z.json());

/** Type the draft through the same input event a member would send. */
export function typeWorkspaceMessage(
  capture: WorkspaceMessageCapture, text: string,
): HTMLTextAreaElement
{
  const field = capture.root.querySelector<HTMLTextAreaElement>('#message')!;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  capture.fixture.detectChanges();
  return field;
}

/** Return the same saved sequence that the server sends after a chat write. */
export function appendedChatResponse(sequence: number): Response
{
  const receipt = { status: appendReceiptSchema.shape.status.value, sequence };
  return Response.json(appendReceiptSchema.parse(receipt));
}

/** Return the saved file identity and stream position sent for uploads and screenshots. */
export function savedFileReceipt(fileId: string, sequence: number, outdated = false)
{
  const status = fileUploadReceiptSchema.shape.status.value;
  const receipt = { status, sequence, fileId };
  if (outdated)
    return fileUploadReceiptSchema.parse({ ...receipt, scanWarning: 'outdated' });
  return fileUploadReceiptSchema.parse(receipt);
}
