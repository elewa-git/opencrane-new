/** @file Describe saved worker subscriptions and how they change during an upgrade. */

/** Record which events could queue work for one handler. */
export interface Subscription {
  /** Keep the original queue name even when this installation no longer runs it. */
  name: string;
  /** List the event names this job received when the manifest was saved. */
  eventTypes: string[];
}

/** Report the difference for one job before scanning the event log. */
export interface SubscriptionChange {
  /** Identify the job whose subscriptions changed. */
  handler: string;
  /** List the events whose history may need to be queued. */
  addedTypes: string[];
  /** List the events that should stop creating work for this job. */
  removedTypes: string[];
  /** Count matching historical events as the dispatcher scans the log. */
  eventCount: number;
}
