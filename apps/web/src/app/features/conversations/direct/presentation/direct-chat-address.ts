/** @file Keep the selected conversation in the address without adding browser history entries. */

const conversationParameter = 'conversation';
const missingSelection = '';

/** Open a saved conversation link only when the address names one. */
export function requestedDirectConversationId(): string
{
  const parameters = new URLSearchParams(globalThis.location.search);
  return parameters.get(conversationParameter) ?? missingSelection;
}

/** Reflect the selected conversation in the link without adding another browser history entry. */
export function updateDirectConversationAddress(conversationId: string): void
{
  const address = new URL(globalThis.location.href);
  if (conversationId)
    address.searchParams.set(conversationParameter, conversationId);
  else
    address.searchParams.delete(conversationParameter);
  globalThis.history.replaceState({}, '', address);
}
