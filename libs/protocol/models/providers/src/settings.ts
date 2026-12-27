/** @file Share the actions and connection states used when setting up a model provider. */

/** Name a new connection or save the selected model ids for an existing one. */
export const ProviderAction = {
  /** Create the connection without including a key. */
  Create: 'create',
  /** Replace the enabled models at the reviewed revision. */
  Models: 'models',
  /** Select the default for member chats. */
  SelectChatDefault: 'select_chat_default',
  /** Pause new turns before enabling managed chat calls. */
  StartDrain: 'start',
} as const;

/** Use the latest provider facts to decide whether chat can start. */
export const ProviderStatus = {
  /** Keep a retired connection out of new chat choices. */
  Retired: 'retired',
  /** The connection has no key. */
  NeedsKey: 'needs_key',
  /** A key is stored but has not passed a reachability check. */
  Saved: 'saved_unverified',
  /** The model answered a check on this connection. */
  Ready: 'ready',
} as const;
