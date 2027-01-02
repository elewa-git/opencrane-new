/** @file Describe the saved account and evidence required to replay a tool token renewal. */
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';

type Created = z.infer<typeof connectionCreatedDataSchema>;

/** Require a saved activation so the reader can compare credential generations. */
export type SavedAccount = Created & {
  /** Identify the reviewed account, configuration and previous operation. */
  activation: NonNullable<Created['activation']>;
};

/** Carry the evidence available immediately before a recorded renewal. */
export interface RefreshHistory {
  /** Require the claim to be the last record before confirmation. */
  sequence: number;
  /** Reject renewal if the previous activation is missing. */
  data?: SavedAccount;
  /** Bind the recorded result to the command that started the attempt. */
  refreshAttempt?: StoredEvent;
  /** Use the matching claim to check the deadline and expected sequence. */
  refreshClaim?: StoredEvent;
}
