/** @file Find the registered schema for a saved event or list the supported event names. */
import type { EventDefinition } from '@opencrane/events-definitions/types';
import { eventRegistry } from './registry.ts';

const registryByType = new Map(eventRegistry.map((entry) => [entry.type, entry]));

/** Use the same definition for a saved event and a newly received one. */
export function getEventDefinition(type: string): EventDefinition | undefined {
  return registryByType.get(type);
}

/** Keep the catalogue order when listing the supported events. */
export function listEventTypes(): string[] {
  return eventRegistry.map((entry) => entry.type);
}
