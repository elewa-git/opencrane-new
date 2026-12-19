import type { Page } from 'playwright';

export type DirectExchange = {
  conversationId: string;
  memberMessage: string;
  ownerMessage: string;
};

/** Visit the workspace using the previous owner’s browser after the handover. */
export async function openFormerOwnerChat(
  previousOwner: Page,
  origin: string,
  _exchange: DirectExchange,
): Promise<void> {
  await previousOwner.goto(`${origin}/workspace`);
  await previousOwner.getByRole('textbox', { name: 'Message' }).waitFor();
}
