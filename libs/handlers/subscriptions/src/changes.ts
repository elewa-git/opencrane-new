/** @file Compare event subscriptions for dispatcher startup and offline upgrades. */

import { z } from 'zod';

import type { SubscriptionChange } from './subscriptions.types.ts';

/** Accept retired job and event names so an upgrade can remove their subscriptions. */
export const subscriptionSchema = z.object({
  name: z.string(),
  eventTypes: z.array(z.string()),
});

const manifestSchema = z.array(subscriptionSchema);

/** Stop the upgrade before scanning history if either saved list has the wrong shape. */
function subscriptions(manifest: string): z.output<typeof manifestSchema>
{
  const parsed = manifestSchema.safeParse(JSON.parse(manifest));
  if (!parsed.success)
    throw new Error('Invalid dispatcher manifest');

  return parsed.data;
}

/** Keep the first position of each job and its last recorded set of event names. */
function eventsByJob(manifest: string): Map<string, string[]>
{
  const entries = subscriptions(manifest);
  const byName = new Map<string, string[]>();
  for (const entry of entries)
    byName.set(entry.name, entry.eventTypes);

  return byName;
}

/** Select events missing from the other list without changing their order. */
function difference(source: string[], other: string[]): string[]
{
  /** Check whether the other version subscribes to this event. */
  function missing(name: string): boolean
  {
    return !other.includes(name);
  }

  return source.filter(missing);
}

/** List new and retired subscriptions before the dispatcher counts historical events. */
export function subscriptionChanges(stored: string, current: string): SubscriptionChange[]
{
  const oldByName = eventsByJob(stored);
  const newByName = eventsByJob(current);
  const names = new Set([...oldByName.keys(), ...newByName.keys()]);
  const changes: SubscriptionChange[] = [];
  for (const handler of names) {
    const previous = oldByName.get(handler) ?? [];
    const next = newByName.get(handler) ?? [];
    const addedTypes = difference(next, previous);
    const removedTypes = difference(previous, next);
    if (addedTypes.length || removedTypes.length) {
      const change = { handler, addedTypes, removedTypes, eventCount: 0 };
      changes.push(change);
    }
  }
  return changes;
}
