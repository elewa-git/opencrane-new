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

/** Forbid caller-supplied destinations, headers and tool arguments. */
export const checkRequest = z.strictObject({
  silo: recordIdSchema,
  memberId: recordIdSchema,
  serverId: recordIdSchema,
  connectionId: recordIdSchema,
  sequence: sequence.positive(),
  material: personalKeyCommandSchema.shape.material,
});

/** Return only the account identifier allowed in a saved verification. */
export const checkReply = z.strictObject({ subject: connectionSubjectSchema });
