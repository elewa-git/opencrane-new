/** @file Check saved grants and revocations before readers use them to establish access. */
import { z } from 'zod';
import { id } from '@opencrane/events-fields';

/** Require the resource, the recipient and who granted access. */
export const grantGivenDataSchema = z
  .object({
    resourceType: id,
    resourceId: id,
    granteeId: id,
    granteeKind: z.enum(['member', 'team', 'assistant']),
    grantedBy: id,
  })
  .strict();

/** Keep revocations readable when the recipient kind was omitted from an earlier record. */
export const grantRevokedDataSchema = z
  .object({ resourceType: id, resourceId: id, granteeId: id,
    granteeKind: z.enum(['member', 'team', 'assistant']).optional(), revokedBy: id })
  .strict();
