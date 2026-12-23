import type { ChangeDetectorRef } from '@angular/core';
import { chatAppendReceiptSchema } from '@opencrane/protocol';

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
  const receipt = { status: chatAppendReceiptSchema.shape.status.value, sequence };
  return Response.json(chatAppendReceiptSchema.parse(receipt));
}
