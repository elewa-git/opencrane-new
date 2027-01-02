/** @file Describe the services and the request needed to change which websites are allowed. */
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { egressDomainsCommandSchema } from '@opencrane/protocol-computers-destinations';

/** Use the same customer installation for identity checks and saved settings. */
export interface EgressOptions {
  /** Name the customer installation that owns the list. */
  silo: string;
  /** Read and save the list in this installation's event log. */
  store: EventStore;
  /** Check administrator rights here. Requests are refused if its silo differs. */
  binding: Binding;
}

/** Bind the list and expected sequence to the command id supplied for this change. */
export type EgressDomainsCommand = ReturnType<typeof egressDomainsCommandSchema.parse>;
