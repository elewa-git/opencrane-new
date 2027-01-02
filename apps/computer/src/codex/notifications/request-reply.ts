/** @file Check the raw Codex reply before a Computer tries to use a thread or turn. */

import { messageJsonSchema } from '@opencrane/protocol-json';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';

type Transport<Response> = {
  /** Supply a reply for validation before the caller reads operation-specific fields. */
  rpc(method: string, params: JsonObject): Promise<Response>;
};

const reply = messageJsonSchema.optional();

/** Preserve a missing result for acknowledgements. The operation checks all fields it needs. */
export function checkedRpc<Response>(connection: Transport<Response>)
{
  /** Keep a malformed response from reaching the code that reads its fields. */
  return async function request(method: string, params: JsonObject): Promise<JsonValue | undefined>
  {
    return reply.parse(await connection.rpc(method, params));
  };
}
