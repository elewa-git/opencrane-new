/** @file Load the saved website list at the stream position used for one connection check. */
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import {
  egressDomainsDataSchema,
  egressDomainsEvent,
  egressPolicySubject,
} from '@opencrane/events-egress/domains';

/** Read the exact saved policy at the position used for this connection check. */
export async function readEgressDomains(store: EventStore, silo: string, deadline: number)
{
  const subject = egressPolicySubject(silo);
  const sequence = await store.head(subject, deadline);
  const domains: string[] = [];
  if (sequence === 0) {
    return { domains, sequence };
  }
  const saved = await readEventAt(store, subject, sequence, deadline);
  if (!saved || saved.event.silo !== silo || saved.event.type !== egressDomainsEvent.type) {
    throw new Error('Domain setting unavailable');
  }
  const data = egressDomainsDataSchema.parse(saved.event.data);
  return { domains: data.domains, sequence, saved };
}
