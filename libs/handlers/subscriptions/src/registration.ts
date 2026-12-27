/** @file Check the live worker catalogue before the dispatcher compares or saves its manifest. */

import { handlerSubscriptions, type HandlerName } from '@opencrane/events/handlers';

import type { RegisteredSubscription } from './subscriptions.types.ts';

/** Keep the same refusal for a duplicate job, a missing job or a changed subscription. */
const mismatchedRegistration = 'Duplicate handler or subscriptions differ from catalogue';

/** Compare every position so a missing event or a different order stops worker startup. */
function matchesCatalogue(actual: readonly string[], expected: readonly string[]): boolean
{
  if (actual.length !== expected.length)
    return false;

  for (let index = 0; index < expected.length; index++)
  {
    if (actual[index] !== expected[index])
      return false;
  }
  return true;
}

/** Keep saved manifests independent of the order in which workers register. */
function compareNames(first: RegisteredSubscription, second: RegisteredSubscription): number
{
  return first.name.localeCompare(second.name);
}

/** Refuse duplicate jobs or changed triggers and return a manifest in job name order. */
export function checkHandlers(handlers: readonly RegisteredSubscription[]): string
{
  const names = new Set<HandlerName>();
  const manifest: RegisteredSubscription[] = [];
  for (const handler of handlers)
  {
    const { name, eventTypes } = handler;
    if (names.has(name) || !Object.hasOwn(handlerSubscriptions, name))
      throw new Error(mismatchedRegistration);

    const expected = handlerSubscriptions[name];
    if (!Array.isArray(eventTypes) || !matchesCatalogue(eventTypes, expected))
      throw new Error(mismatchedRegistration);

    names.add(name);
    const subscription = { name, eventTypes: expected };
    manifest.push(subscription);
  }
  manifest.sort(compareNames);
  return JSON.stringify(manifest);
}
