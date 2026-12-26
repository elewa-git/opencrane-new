/** @file Tie one reviewed call to the exact Routine occurrence and company account. */
import { z } from 'zod';
import { requestReferenceSchema } from '@opencrane/events-fields';

const integer = z.int();
const revision = integer.positive();
const text = z.string();
// Keep the original expression and default failure message on older Routine records.
const digest = text.regex(/^[a-f0-9]{64}$/u);

/** Check the saved occurrence, account references and digests together. */
export const routineApprovalBindingSchema = z.strictObject({
  routineId: requestReferenceSchema,
  occurrenceId: requestReferenceSchema,
  rootId: requestReferenceSchema,
  threadId: requestReferenceSchema,
  payingGroupId: requestReferenceSchema,
  profileId: requestReferenceSchema,
  profileRevision: revision,
  connectionRevision: revision,
  selectionRevision: revision,
  companyAccountId: requestReferenceSchema,
  accountDigest: digest,
  scopeDigest: digest,
  destinationDigest: digest,
});
