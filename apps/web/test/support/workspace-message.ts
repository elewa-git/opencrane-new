import { z } from 'zod';
import type { ChangeDetectorRef } from '@angular/core';
import { appendReceiptSchema, fileUploadReceiptSchema } from '@opencrane/protocol-record-receipts';

const messageFields = {
  id: z.string(),
  text: z.string(),
  attachmentIds: z.array(z.string()).optional(),
};
const messageCommand = z.object(messageFields).catchall(z.json());

/** Read the message sent by the workspace while retaining extra options for assertions. */
export { messageCommand };

export interface WorkspaceMessageCapture {
  root: HTMLElement;
  fixture: Pick<ChangeDetectorRef, 'detectChanges'>;
}

export function typeWorkspaceMessage(
  capture: WorkspaceMessageCapture, text: string,
): HTMLTextAreaElement {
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
