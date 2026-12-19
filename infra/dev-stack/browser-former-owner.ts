import assert from 'node:assert/strict';
import type { Page } from 'playwright';

export type DirectExchange = {
  conversationId: string;
  memberMessage: string;
  ownerMessage: string;
};

/** Reopen the same colleague chat even when the former owner skipped assistant setup. */
export async function openFormerOwnerChat(
  previousOwner: Page,
  origin: string,
  exchange: DirectExchange,
): Promise<void> {
  await previousOwner.setViewportSize({ width: 1280, height: 900 });
  await previousOwner.goto(`${origin}/workspace`);
  const recent = previousOwner.getByRole('link', { name: 'Recent conversations', exact: true });
  await recent.click();

  // Earlier runs can leave several direct conversations with the same colleague.
  const path = `/workspace/direct?conversation=${encodeURIComponent(exchange.conversationId)}`;
  const conversation = previousOwner.locator(`a[href="${path}"]`);
  await conversation.click();
  await previousOwner.waitForURL(origin + path);
  const transcript = previousOwner.locator('.transcript');
  const received = transcript.getByText(exchange.memberMessage, { exact: true });
  const sent = transcript.getByText(exchange.ownerMessage, { exact: true });
  await received.waitFor();
  await sent.waitFor();
  const composer = previousOwner.getByRole('textbox', { name: 'Message', exact: true });
  await composer.waitFor();
  assert(await composer.isEditable(), 'The former owner needs an editable direct chat composer');
}
