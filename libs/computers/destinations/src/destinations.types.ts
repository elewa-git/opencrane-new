import type { Binding } from '@opencrane/authz';
import type { EventStore } from '@opencrane/event-store';

/** Use the same customer installation for identity checks and saved settings. */
export interface EgressOptions { silo: string; store: EventStore; binding: Binding }
