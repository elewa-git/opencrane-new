/** @file Keep Memory test requests independent of the production MCP implementation. */

/** Match the version sent in each fixture's metadata and HTTP header. */
export const wireVersion = '2026-07-28';

/** Record the MCP methods and Codex requests observed during private tool discovery. */
export const Method = {
  /** List the approved definitions after discovery. */
  Tools: 'tools/list',
  /** Attempt one operation under the identity of the active thread. */
  Call: 'tools/call',
  /** Discover the Memory server for a specific catalogue load. */
  Discover: 'server/discover',
  /** Ask Codex to refresh the tool list for this thread. */
  Reload: 'config/mcpServer/reload',
  /** Check that the tools which Codex found match the reviewed catalogue. */
  Inventory: 'mcpServerStatus/list',
} as const;
