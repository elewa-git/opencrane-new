/** @file Describe the grant and membership events saved by the integration access suites. */

import type { EventPayload } from '@opencrane/events-definitions/types';

/** Append one change and let OpenFGA apply it to the local test silo. */
export interface GrantFixtureEvent {
  /** Select the stream that owns this record. */
  stream: string;
  /** Select the event definition used to check the payload. */
  type: string;
  /** Supply the grant, role or installation details for that event. */
  data: EventPayload;
  /** Override the local silo to test rejection of a foreign grant. */
  silo?: string;
}

/** Optionally hold back an access update while the reader checks the saved event. */
export interface GrantReadFixtureEvent extends GrantFixtureEvent {
  /** Set this to false to keep OpenFGA behind the event log. */
  apply?: boolean;
}
