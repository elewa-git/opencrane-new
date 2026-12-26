import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { egressDomainsCommandSchema } from '@opencrane/protocol-computers-destinations';

/** Use the same customer installation for identity checks and saved settings. */
export interface EgressOptions { silo: string; store: EventStore; binding: Binding }

/** Bind the list and expected sequence to the command id supplied for this change. */
export type EgressDomainsCommand = ReturnType<typeof egressDomainsCommandSchema.parse>;
