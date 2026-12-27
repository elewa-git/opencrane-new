/** @file Describe a request to withdraw facts and the services needed to check it. */
import type { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';

import type { requestSchema } from '../withdrawal-request.schema.ts';

/** Identify the turn that holds the facts and, for a changed fact, the event that changed it. */
export type Request = z.infer<typeof requestSchema>;

/** Supply the event store and permission service used to confirm a withdrawal. */
export type Options = {
  /** Name the installation that owns the turn. */
  silo: string;
  /** Read the turn and Memory history, and save the withdrawal. */
  store: EventStore;
  /** Reach the permission service. Only a withdrawal for lost access needs it. */
  binding?: Binding;
};
