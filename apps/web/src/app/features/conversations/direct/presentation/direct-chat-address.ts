/** @file Keep the selected conversation in the address without adding browser history entries. */

/** Open a saved conversation link only when the address names one. */
export function requestedDirectConversationId(): string
{
  return new URLSearchParams(globalThis.location.search).get('conversation') ?? '';
}

/** Reflect the selected conversation in the link without adding another browser history entry. */
export function updateDirectConversationAddress(conversationId: string): void
{
  const address = new URL(globalThis.location.href);
  if (conversationId) address.searchParams.set('conversation', conversationId);
  else address.searchParams.delete('conversation');
  globalThis.history.replaceState({}, '', address);
}
