/** @file Describe saved worker subscriptions and how they change during an upgrade. */

import type { z } from 'zod';

import type { HandlerName } from '@opencrane/events/handlers';

import type { subscriptionSchema } from './changes.ts';

/** Identify a live worker by its catalogue name and ordered subscriptions. */
export interface RegisteredSubscription
{
  /** Match the queue that will receive each event. */
  readonly name: HandlerName;
  /** Preserve the catalogue order when saving the dispatcher manifest. */
  readonly eventTypes: readonly string[];
}

/** Use the checked job and event names from one saved subscription. */
export type Subscription = z.infer<typeof subscriptionSchema>;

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
