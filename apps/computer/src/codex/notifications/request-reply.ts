/** @file Check the raw Codex reply before a Computer tries to use a thread or turn. */

import { messageJsonSchema } from '@opencrane/protocol-json';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import type { codexConnection } from '../codex-connection.ts';

const reply = messageJsonSchema.optional();

/** Preserve a missing result for acknowledgements. The operation checks all fields it needs. */
export function checkedRpc(connection: Pick<ReturnType<typeof codexConnection>, 'rpc'>)
{
  /** Keep a malformed response from reaching the code that reads its fields. */
  return async function request(method: string, params: JsonObject): Promise<JsonValue | undefined>
  {
    return reply.parse(await connection.rpc(method, params));
  };
}
