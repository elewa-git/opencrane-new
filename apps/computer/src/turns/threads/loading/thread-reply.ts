/** @file Check how Codex stores the native thread before binding a private session to it. */

import { jsonObject } from '../../../json/message.ts';
import type { JsonObject, JsonValue } from '../../../json/message.types.ts';

/** Check that the private thread does not persist a conversation on disk. */
export function isEphemeralThread(thread: JsonObject)
{
  const environments = thread['environments'];
  return thread['ephemeral'] === true && thread['path'] === null
    && Array.isArray(environments) && environments.length === 0;
}

/** Keep the original result and its extra fields while requiring a named thread. */
export function threadReply(result: JsonValue | undefined, refusal: string)
{
  const response = jsonObject(result);
  const thread = jsonObject(response['thread']);
  const id = thread['id'];
  if (typeof id !== 'string')
    throw new Error(refusal);
  return { response, thread, id };
}
