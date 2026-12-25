/** @file Check how Codex stores the native thread before binding a private session to it. */

import type { JsonObject } from '../../../json/message.types.ts';

/** Check that the private thread does not persist a conversation on disk. */
export function isEphemeralThread(thread: JsonObject)
{
  const environments = thread['environments'];
  return thread['ephemeral'] === true && thread['path'] === null
    && Array.isArray(environments) && environments.length === 0;
}
