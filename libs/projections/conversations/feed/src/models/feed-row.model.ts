/** @file Describe one saved chat entry as it comes back from the feed table. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Keep the column names and text values that PostgreSQL returns. */
export type FeedRow = {
  /** Locate the event in the event log. */
  position: string;
  /** Identify the event behind this entry. */
  event_id: string;
  /** Name the kind of event. */
  type: string;
  /** Hold the details saved for the chat. */
  data: EventEnvelope['data'];
  /** Show when the event was recorded. */
  time: string;
};
