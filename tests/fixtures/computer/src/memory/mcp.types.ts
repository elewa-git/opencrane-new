/** @file Describe the optional identity and metadata sent by a test Memory caller. */

import type { z } from 'zod';
import type { messageObjectSchema } from '@opencrane/protocol-json';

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
