/** @file Compare event subscriptions for dispatcher startup and offline upgrades. */

import type { Subscription, SubscriptionChange } from './subscriptions.types.ts';

/** Reject non-text event names before comparing subscriptions. */
function isString(value: unknown): value is string {
  return typeof value === "string";
}
/** Check the queue name and each of its saved event names. */
function isSubscription(value: unknown): value is Subscription {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const name: unknown = Reflect.get(value, "name");
  const eventTypes: unknown = Reflect.get(value, "eventTypes");
  return isString(name) && Array.isArray(eventTypes) && eventTypes.every(isString);
}
/** Refuse a malformed list before the dispatcher can change its saved position. */
function subscriptions(manifest: string): Subscription[] {
  const parsed: unknown = JSON.parse(manifest);
  if (!Array.isArray(parsed) || !parsed.every(isSubscription)) {
    throw new Error("Invalid dispatcher manifest");
  }
  return parsed;
}
/** Compare saved and proposed jobs in the order each handler first appears. */
export function subscriptionChanges(stored: string, current: string): SubscriptionChange[] {
  const oldSubscriptions = subscriptions(stored);
  const newSubscriptions = subscriptions(current);
  const oldByName = new Map<string, string[]>();
  const newByName = new Map<string, string[]>();
  for (const subscription of oldSubscriptions) {
    oldByName.set(subscription.name, subscription.eventTypes);
  }
  for (const subscription of newSubscriptions) {
    newByName.set(subscription.name, subscription.eventTypes);
  }
  const names = new Set([...oldByName.keys(), ...newByName.keys()]);
  const changes: SubscriptionChange[] = [];
  for (const handler of names) {
    const previous = oldByName.get(handler) ?? [];
    const next = newByName.get(handler) ?? [];
    /** Include only events the job did not previously receive. */
    function added(type: string) {
      return !previous.includes(type);
    }
    /** Identify old subscriptions that the new worker no longer needs. */
    function removed(type: string) {
      return !next.includes(type);
    }
    const addedTypes = next.filter(added);
    const removedTypes = previous.filter(removed);
    if (addedTypes.length || removedTypes.length) {
      changes.push({ handler, addedTypes, removedTypes, eventCount: 0 });
    }
  }
  return changes;
}
