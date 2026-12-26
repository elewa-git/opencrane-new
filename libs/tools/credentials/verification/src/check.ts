/** @file Limit a private identity check to a member and the exact connection Server reviewed. */

import { z } from 'zod';

import { connectionSubjectSchema } from '@opencrane/events-connections/accounts';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { personalKeyCommandSchema } from '@opencrane/protocol/personal-connections';

/** Route only candidate checks to the mutually authenticated Gateway listener. */
export const keyCheckPath = '/personal-keys/verify';

/** End a failed private exchange without retrying an uncertain send. */
export const checkTimeoutMs = 15_000;

/** Allow for JSON escaping of the candidate and identifiers, while bounding private uploads. */
export const maximumCheckBytes = 16_384;

const sequence = z.int();

/** Allow Approver to receive the member and exact saved revision without any key material. */
export const keyCheckReference = z.strictObject({
  silo: recordIdSchema,
  memberId: recordIdSchema,
  serverId: recordIdSchema,
  connectionId: recordIdSchema,
  sequence: sequence.positive(),
});

/** Add the candidate only for the authenticated request from Server to Gateway. */
export const checkRequest = z.strictObject({
  ...keyCheckReference.shape,
  material: personalKeyCommandSchema.shape.material,
});

/** Return only the account identifier allowed in a saved verification. */
export const checkReply = z.strictObject({ subject: connectionSubjectSchema });
