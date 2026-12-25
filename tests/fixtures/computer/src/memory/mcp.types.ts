/** @file Describe the optional identity and metadata sent by a test Memory caller. */

import type { z } from 'zod';
import type { messageObjectSchema } from '@opencrane/protocol-json';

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

/** Send only MCP methods over HTTP. Codex handles reload and inventory on its own socket. */
export type ProxyMethod = typeof Method.Tools | typeof Method.Discover | typeof Method.Call;

/** Supply JSON fields to the real proxy so it decides which tool arguments to admit. */
export type MemoryFields = z.output<typeof messageObjectSchema>;

/** Let refusal tests submit a caller or thread that differs from the active session. */
export type CallIdentity = {
  /** Override the token used to authenticate the request. */
  caller?: string;
  /** Override the thread recorded in the MCP metadata. */
  threadId?: string;
};

/** Identify one Memory request without changing the tool's own arguments. */
export type MemoryCallOptions = {
  /** Add request headers when testing what the proxy forwards. */
  headers?: Record<string, string>;
  /** Reuse a known call identifier when checking replays or uncertain results. */
  callId?: string;
  /** Supply a different caller or thread to exercise access checks. */
  identity?: CallIdentity;
};
