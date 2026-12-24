/** @file Choose the initial Memory mode for the composer without granting permission to start a turn. */

import { z } from 'zod';

import { sessionConfiguration } from '@opencrane/events/session-configuration';
import { turnExecutionModeSchema } from '@opencrane/events-conversations-turns/fields';

/** Expose only the mode the browser can offer before the server checks the actual turn. */
export const sessionDefaultsSchema = z.strictObject({
  executionMode: turnExecutionModeSchema,
});

/** Use the saved assistant kind while keeping Memory disabled until admission is checked. */
export function sessionDefaults(assistantKind: string | undefined)
{
  const session = { conversation: {}, assistantKind, memoryEnabled: false };
  const configuration = sessionConfiguration(session);
  const defaults = { executionMode: configuration.executionMode };
  return sessionDefaultsSchema.parse(defaults);
}
