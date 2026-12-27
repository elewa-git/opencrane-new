/** @file Limit the catalogue agent to a registered installation or refresh at one revision. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';

/** Select which saved operation must still be current for this single page. */
export const CatalogueOperation = {
  /** Read the description or a page before the first inventory is recorded. */
  Install: 'catalogue.install.v1',
  /** Read the same registered server again against its saved policy. */
  Refresh: 'catalogue.refresh.v1',
} as const;

/** Limit the saved permission check and Gateway's wait for a single reply to two seconds. */
export const catalogueDecisionWindowMs = 2_000;

const sequence = z.int();
const position = sequence.positive();

/** Keep these values fixed from the start of discovery through the last page. */
export const catalogueJob = z.strictObject({
  operation: z.enum(CatalogueOperation),
  silo: recordIdSchema,
  serverId: recordIdSchema,
  registrationId: recordIdSchema,
  registrationSequence: position,
  policyRevision: position,
});

const fields = catalogueJob.extend({
  requestId: z.uuidv4(),
  method: z.enum(InventoryMethod),
});

/** Keep installation separate from the review of an inventory saved later. */
function validPosition(reference: z.infer<typeof fields>)
{
  if (reference.operation === CatalogueOperation.Install)
    return reference.registrationSequence === reference.policyRevision;
  return reference.registrationSequence < reference.policyRevision;
}

/** Validate an address-free request. Gateway keeps the remote address and page cursor. */
export const catalogueReference = fields.refine(validPosition);

/** Echo the exact reference, including its fresh request ID, with the approval for this page. */
export const catalogueReply = catalogueReference.safeExtend({ approved: z.boolean() });
