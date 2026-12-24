/** @file Keep the original keys and values when decoding messages for Computer field checks. */

import { messageJsonSchema } from '@opencrane/protocol-json';
import type { JsonObject, JsonValue } from './message.types.ts';

/** Decode text after the caller has enforced its size limit. Reject malformed JSON. */
export function parseJson(text: string): JsonValue
{
  return messageJsonSchema.parse(JSON.parse(text));
}

/** Reject arrays and non-JSON data before a caller looks up and checks named fields. */
export function jsonObject<Value>(value: Value): JsonObject
{
  const parsed = messageJsonSchema.safeParse(value);
  if (!parsed.success)
    throw new Error('Expected object', { cause: parsed.error });

  const message = parsed.data;
  if (message === null || typeof message !== 'object' || Array.isArray(message))
    throw new Error('Expected object');

  return message;
}
