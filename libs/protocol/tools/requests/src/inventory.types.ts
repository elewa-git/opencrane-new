/** @file Identify the MCP requests allowed to read a tool catalogue before approval. */

/** These MCP methods can read a catalogue. Neither can run a tool. */
export const InventoryMethod = {
  /** Ask which protocol versions and tools the server supports. */
  Discover: 'server/discover',
  /** Fetch the first page or continue from an earlier reply. */
  List: 'tools/list',
} as const;

/** Keep the method names that the remote server expects on the wire. */
export type InventoryMethod = typeof InventoryMethod[keyof typeof InventoryMethod];
