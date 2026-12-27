/** @file Describe saved worker subscriptions and how they change during an upgrade. */

import type { HandlerName } from '@opencrane/events/handlers';

/** Identify a live worker by its catalogue name and ordered subscriptions. */
export interface RegisteredSubscription
{
  /** Match the queue that will receive each event. */
  readonly name: HandlerName;
  /** Preserve the catalogue order when saving the dispatcher manifest. */
  readonly eventTypes: readonly string[];
}

/** Report the difference for one job before scanning the event log. */
export interface SubscriptionChange
{
  /** Identify the job whose subscriptions changed. */
  handler: string;
  /** List the events whose history may need to be queued. */
  addedTypes: string[];
  /** List the events that should stop creating work for this job. */
  removedTypes: string[];
  /** Count matching historical events as the dispatcher scans the log. */
  eventCount: number;
}
