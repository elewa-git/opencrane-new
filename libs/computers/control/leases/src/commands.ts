/** @file Validate desktop writer commands before reading a lease or changing a session. */
import { z } from 'zod';

import { takeoverEndReasonSchema } from '@opencrane/events-computers-control/control';
import { recordIdSchema } from '@opencrane/events-fields/ids';

const id = recordIdSchema;
const generation = z.int();
const generationNumber = generation.positive();

/** Check the current Computer and running Pod against the lease. */
export const readyIdentity = z.object({ assistantId: id, computerId: id,
  generation: generationNumber, podUid: id });
const common = z.object({ commandId: id, assistantId: id, computerId: id,
  generation: generationNumber, podUid: id, conversationId: id,
  requesterId: id, requesterEventId: id, takeoverId: id, leaseId: id,
  writerSessionId: id });

const grantFields = common.extend({
  proxyInstanceId: id,
  expiresAt: z.iso.datetime(),
  originalExpiresAt: z.iso.datetime(),
});

/** Require both expiries when the requester starts a writer session. */
export const grantSchema = grantFields.strict();

/** Keep renewal fields identical to the grant so the original expiry can be checked. */
export const renewSchema = grantSchema.strict();

/** Identify the session to stop accepting input from. */
export const returnSchema = common.strict();

const endFields = common.extend({ reason: takeoverEndReasonSchema });

/** Bind the reason for closing the lease to the original session. */
export const endSchema = endFields.strict();
