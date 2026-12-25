/** @file Share add-on request paths and the checks for member and administrator messages. */

import { z } from 'zod';
import {
  addonRequestInputSchema,
  addonDecisionInputSchema,
} from '@opencrane/events/addon-requests';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

const reviewQueue = '/api/org/addon-requests';

/** Use the same route for a Server parameter and the encoded ID supplied by Web. */
function decisionRoute(segment: string): string
{
  return `${reviewQueue}/${segment}/decision`;
}

/** Keep the request ID within one path segment when submitting a decision. */
function decisionPath(requestId: string): string
{
  const segment = encodeURIComponent(requestId);
  return decisionRoute(segment);
}

/** Let a member list their own requests and submit a new one. */
export const addonSubmission = {
  /** Server identifies the member from the signed-in session. */
  path: '/api/my/addon-requests',
  /** Check the request before Server adds the member ID. */
  input: addonRequestInputSchema,
} as const;

/** Give Web and Server one contract for reviewing the organisation's add-on requests. */
export const addonReview = {
  /** List requests visible to an administrator. */
  queue: reviewQueue,
  /** Register the route that binds a decision to a request ID. */
  route: decisionRoute(':requestId'),
  /** Address a single request from the browser. */
  path: decisionPath,
  /** Check the reviewed tool selection or the reason for declining. */
  input: addonDecisionInputSchema,
} as const;

const addonRequestRowSchema = addonRequestInputSchema.extend({
  requestedBy: recordIdSchema,
  requesterName: z.string(),
  requestedAt: z.iso.datetime(),
  decision: addonDecisionInputSchema.nullable(),
});

/** Check the visible requests and the tool choices available to this caller. */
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
