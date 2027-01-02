/** @file Describe how an isolated NATS test server should start. */

import type { Clock } from '@opencrane/event-store-nats-connection/clock';

/** Choose provisioning, certificate sharing and timekeeping for one temporary event store. */
export interface NatsFixtureOptions
{
  /** Create the EVENTS stream before returning the test server unless explicitly disabled. */
  provision?: boolean;
  /** Generate an authority and credentials that no other fixture can use. */
  freshCertificates?: boolean;
  /** Create a fresh issuer and a private writer for this one budget stream. */
  budgetSilo?: string;
  /** Use this test clock for event reads and writes instead of the system clock. */
  clock?: Clock;
}
