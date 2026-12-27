/** @file Check the live worker catalogue before the dispatcher compares or saves its manifest. */

import { handlerSubscriptions } from '@opencrane/events/handlers';

import type { RegisteredSubscription } from './subscriptions.types.ts';

/** Refuse duplicate jobs or changed triggers and return a manifest in job name order. */
export function checkHandlers(handlers: readonly RegisteredSubscription[]): string {
  const names = new Set<string>();
  for (const handler of handlers) {
    if (
      names.has(handler.name) ||
      JSON.stringify(handler.eventTypes) !==
        JSON.stringify(handlerSubscriptions[handler.name])
    ) {
      throw new Error(
        "Duplicate handler or subscriptions differ from catalogue",
      );
    }
    names.add(handler.name);
  }
  return JSON.stringify(
    handlers
      .map(({ name, eventTypes }) => ({ name, eventTypes }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
}
