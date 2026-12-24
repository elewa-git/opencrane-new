import type { EventStore } from '@opencrane/event-store';
import type { Query } from '@opencrane/projections';
import type { RetainedCall } from './original-call-status.ts';

/** Ask the original computer whether it still holds this assistant's call. */
export type ReadRetainedCall = (approvalId: string, assistantId: string,
    computerId: string) => Promise<RetainedCall | undefined>;

/** Read requests and check for a waiting call without taking the rest of the chat settings. */
export type ApprovalRequestOptions = {
  silo: string;
  store: EventStore;
  db: Query;
  retainedCall?: ReadRetainedCall;
};
