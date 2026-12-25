/** @file Read bounded request bodies and write JSON responses for local Computer services. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { messageJsonSchema, messageObjectSchema } from '@opencrane/protocol-json';
import type { JsonObject, JsonValue } from '../json/message.types.ts';

const maximumBodyBytes = 2_000_000;

/** Require byte chunks and reject oversized JSON before decoding it. */
export async function body(req: IncomingMessage): Promise<JsonValue>
{
  const input: AsyncIterable<Buffer | string> = req;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of input) {
    if (!Buffer.isBuffer(chunk))
      throw new Error('Expected bytes');
    size += chunk.length;
    if (size > maximumBodyBytes)
      throw new Error('Body too large');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  return messageJsonSchema.parse(JSON.parse(bytes.toString()));
}

/** Send a JSON response with the selected HTTP status. */
export function json(res: ServerResponse, value: JsonValue, status = 200): void
{
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
}

/** Require a non-null JSON object before looking up named fields. */
export function record<Value>(value: Value): JsonObject
{
  const parsed = messageObjectSchema.safeParse(value);
  if (!parsed.success)
    throw new Error('Expected object', { cause: parsed.error });
  return parsed.data;
}
