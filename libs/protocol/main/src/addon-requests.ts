import { z } from 'zod';
import {
  addonRequestInputSchema,
  addonDecisionInputSchema,
} from '@opencrane/events/addon-requests';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

export { addonRequestInputSchema, addonDecisionInputSchema };
const addonRequestRowSchema = addonRequestInputSchema.extend({
  requestedBy: recordIdSchema,
  requesterName: z.string(),
  requestedAt: z.iso.datetime(),
  decision: addonDecisionInputSchema.nullable(),
});
export const addonRequestsSchema = z.strictObject({
  rows: z.array(addonRequestRowSchema),
  tools: z.array(z.strictObject({ serverId: recordIdSchema, name: z.string() })),
});

/** Describe what Server can confirm after a member requests a tool or an admin decides. */
export const AddonRequestStatus = {
  /** The request or decision is saved. */
  Appended: appendReceiptSchema.shape.status.value,
  /** The expected request is missing or has already changed. */
  Conflict: 'conflict',
  /** The event store did not accept the change. */
  Rejected: 'rejected',
  /** Server cannot confirm the outcome. */
  Unavailable: 'unavailable',
  /** The selected tool has no current review. */
  UnreviewedTool: 'unreviewed_tool',
  /** The request failed an access or input check. */
  Refused: 'refused',
} as const;

/** Tell the browser which access or input check failed without exposing private details. */
export const AddonRefusal = {
  /** The person needs to sign in. */
  NoSession: 'no_session',
  /** The session and the organisation do not match. */
  WrongSilo: 'wrong_silo',
  /** The change did not come from this website. */
  WrongOrigin: 'wrong_origin',
  /** Only an owner or admin can review other members' requests. */
  AdminRequired: 'admin_required',
  /** The caller needs active membership. */
  AccessRequired: 'access_required',
  /** The path, query or command failed validation. */
  InvalidInput: 'invalid_input',
} as const;

const statuses = z.enum(Object.values(AddonRequestStatus));
const statusWithoutReason = statuses.exclude([AddonRequestStatus.Refused]);
const outcome = z.strictObject({ status: statusWithoutReason });
const refusal = z.strictObject({
  status: z.literal(AddonRequestStatus.Refused),
  reason: z.enum(AddonRefusal),
});

/** Keep the internal append cause, event and sequence out of the public reply. */
export const addonRequestResultSchema = z.discriminatedUnion('status', [outcome, refusal]);
