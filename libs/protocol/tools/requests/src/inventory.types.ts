/** @file Name the MCP catalogue requests and the caching rules for their replies. */

/** These MCP methods can read a catalogue. Neither can run a tool. */
export const InventoryMethod = {
  /** Ask which protocol versions and tools the server supports. */
  Discover: 'server/discover',
  /** Fetch the first page or continue from an earlier reply. */
  List: 'tools/list',
} as const;

/** Keep the method names that the remote server expects on the wire. */
export type InventoryMethod = typeof InventoryMethod[keyof typeof InventoryMethod];

/** A complete reply may advertise either a shared or a private cache. */
export const CacheScope = {
  /** Allow a shared cache to keep the result. */
  Public: 'public',
  /** Keep the result in the requesting client's cache. */
  Private: 'private',
} as const;

/** Require a complete reply on each catalogue query, even for one page of tools. */
export const completeReply = 'complete';
