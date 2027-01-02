/** @file Keep Memory test requests independent of the production MCP implementation. */

import { messageObjectSchema } from '@opencrane/protocol-json';
import type { MemoryFields } from './mcp.types.ts';

/** Match the version sent in each fixture's metadata and HTTP header. */
export const wireVersion = '2026-07-28';

/** Supply the same thread and call identifiers for ordinary and private tool requests. */
export function memoryCall(name: string, args: MemoryFields, threadId: string, callId: string)
{
  const metadata = {
    threadId,
    callId,
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/protocolVersion': wireVersion,
  };
  return { name, arguments: args, _meta: metadata };
}

/** Keep a refused reply for the caller to inspect and reject any malformed envelope. */
export async function memoryReply(response: Response): Promise<MemoryFields>
{
  const message = await response.text();
  return messageObjectSchema.parse(JSON.parse(message));
}
