/** @file Bind each control decision to its requester and to the permission check for that attempt. */
import type { z } from 'zod';

import type { takeoverRefusedDataSchema } from '@opencrane/events-computers-control/control';

/** Reject a write if access has changed since the request was checked. */
export type ControlWriteCheck = (() => Promise<void>) & {
  /** Stop checking permission at this monotonic deadline in milliseconds. */
  deadline: number;
};

/** Distinguish an earlier refusal from a new decision about this command. */
export type Refusal = z.infer<typeof takeoverRefusedDataSchema>;

/** Identify exactly which input an earlier refusal applies to. */
export type Attempt = {
  /** Match a retry to the same request for control. */
  commandId: string;
  /** Keep a refusal for another conversation separate. */
  conversationId: string;
  /** Identify the message whose author asked for control. */
  requesterEventId: string;
  /** Keep a request for an earlier Computer generation separate. */
  generation: number;
};
