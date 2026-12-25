/** @file Send a request for a fresh copy of a file through the current assistant chat. */

import type { ChatSessionStore } from '../session/chat-session.store';

/** Require an empty composer so a share request cannot overwrite text or send unrelated files. */
export function canShareFile(chat: ChatSessionStore): boolean
{
  // Keep Share from replacing a draft or attaching files meant for another message.
  // Let a queued request finish or retry before starting a different one.
  return chat.canSend('Share') && !chat.queued() && !chat.drafts.text()
    && chat.uploadBatch.chips().length === 0;
}

/**
 * Quote the requested path as data and use the normal message flow so the request can be retried.
 */
export async function requestFileShare(
  chat: ChatSessionStore, path: string,
): Promise<void>
{
  if (!canShareFile(chat)) {
    return;
  }
  const quotedPath = JSON.stringify(path);
  const request = `Please share a fresh copy of ${quotedPath} in this chat.`;
  // Keep the request in the composer if sending fails, so its normal Retry remains usable.
  chat.drafts.edit(request);
  await chat.send(request);
}
