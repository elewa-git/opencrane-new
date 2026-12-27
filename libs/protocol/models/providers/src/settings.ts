/** @file Share the actions and connection states used when setting up a model provider. */

/** Identify the change an administrator requested for a model connection. */
export const ProviderAction = {
  /** Create the connection without including a key. */
  Create: 'create',
  /** Server alone supplies the reference after it has saved the key. */
  Key: 'key',
  /** Replace the enabled models at the reviewed revision. */
  Models: 'models',
  /** Select the default for member chats. */
  SelectChatDefault: 'select_chat_default',
  /** Pause new turns before enabling managed chat calls. */
  StartDrain: 'start',
} as const;

/** Describe a saved connection or report that a requested change is missing. */
export const ProviderStatus = {
  /** No change with that command ID was found on the connection. */
  NotFound: 'not_found',
  /** Keep a retired connection out of new chat choices. */
  Retired: 'retired',
  /** The connection has no key. */
  NeedsKey: 'needs_key',
  /** A key is stored but has not passed a reachability check. */
  Saved: 'saved_unverified',
  /** Reachability passed but a model has yet to answer a test. */
  Connected: 'connected_not_tested',
  /** The model answered a check on this connection. */
  Ready: 'ready',
} as const;

/** The attempt exists, but the reader cannot yet confirm its outcome. */
export const unconfirmedProviderCheck = 'outcome_unknown';

/** Preserve the provider's reported outcome even when Web has no label for it yet. */
export function providerTestStatus(outcome: string)
{
  return `model_test_${outcome}`;
}
