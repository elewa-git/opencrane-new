/** @file Bind a worker function to its catalogue name and event triggers. */
import { handlerSubscriptions, type HandlerName } from '@opencrane/events/handlers';

import type { Handler } from './queue.types.ts';

/** Freeze the registration so the worker retains the triggers it was assigned. */
export function registerHandler(
  name: HandlerName,
  handle: Handler['handle'],
): Handler
{
  const subscription = {
    name,
    eventTypes: handlerSubscriptions[name],
    handle,
  };
  return Object.freeze(subscription);
}
