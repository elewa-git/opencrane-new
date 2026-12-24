/** @file Check saved grants and revocations before readers use them to establish access. */
import { z } from 'zod';
import { id } from '@opencrane/events-fields';
import { granteeKindSchema } from './recipients.ts';

const grantTargetFields = {
  resourceType: id,
  resourceId: id,
  granteeId: id,
};

/** Require the resource, the recipient and who granted access. */
export const grantGivenDataSchema = z.strictObject({
  ...grantTargetFields,
  granteeKind: granteeKindSchema,
  grantedBy: id,
});

/** Keep revocations readable when the recipient kind was omitted from an earlier record. */
export const grantRevokedDataSchema = z.strictObject({
  ...grantTargetFields,
  granteeKind: granteeKindSchema.optional(),
  revokedBy: id,
});
