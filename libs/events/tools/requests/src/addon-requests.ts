/** @file Define the fields and writer checks for a tool request and its decision. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';

/** Identify the two changes that build the member’s request history. */
export const AddonEventType = {
  /** A member asked the organisation to provide a service. */
  Requested: 'addon.requested',
  /** An administrator answered an open request. */
  Decided: 'addon.decided',
} as const;

/** Distinguish a selected reviewed tool from a reason for declining the request. */
export const AddonOutcome = {
  /** Identify the existing service that answers the request. */
  Added: 'added',
  /** Explain why the organisation is declining the request. */
  Declined: 'declined',
} as const;

const maximumNameLength = 200;
const maximumPurposeLength = 2000;
const maximumReasonLength = 500;
const maximumLinkLength = 2048;
const trimmedText = storageSafeTextSchema.trim();
const requiredText = trimmedText.min(1);
const requestName = requiredText.max(maximumNameLength);
const requestPurpose = requiredText.max(maximumPurposeLength);
const declineReason = requiredText.max(maximumReasonLength);
const webUrl = z.url();
const boundedWebUrl = webUrl.max(maximumLinkLength);
const httpUrl = boundedWebUrl.regex(/^https?:\/\//iu);
const safeLink = storageSafeTextSchema.pipe(httpUrl);
const optionalLink = safeLink.optional();

/** Check the text and optional link before adding the member’s ID. */
export const addonRequestInputSchema = z.strictObject({
  requestId: z.uuid(),
  name: requestName,
  purpose: requestPurpose,
  link: optionalLink,
});
const added = z.strictObject({ outcome: z.literal(AddonOutcome.Added), serverId: recordIdSchema });
const declined = z.strictObject({ outcome: z.literal(AddonOutcome.Declined),
  reason: declineReason });
/** Require a server ID for an addition or a reason for a decline. */
export const addonDecisionInputSchema = z.discriminatedUnion('outcome', [added, declined]);
/** Bind a saved request to its author. */
export const addonRequestedDataSchema = addonRequestInputSchema.extend({
  requestedBy: recordIdSchema,
});
const decisionIdentity = { requestId: z.uuid(), decidedBy: recordIdSchema };
/** Check which administrator decided the original request. */
export const addonDecidedDataSchema = z.discriminatedUnion('outcome', [
  added.extend(decisionIdentity), declined.extend(decisionIdentity),
]);
const existingServiceExplanation = 'Already available';
/** Register one example of each saved change for replay checks. */
export const addonRequestEvents = [
  event(AddonEventType.Requested, 'addon', 'A member asked for an add-on; nothing is enabled.',
    addonRequestedDataSchema, { requestId: '00000000-0000-4000-8000-000000000001',
      name: 'Calendar', purpose: 'Plan my week', requestedBy: 'alice' }),
  event(AddonEventType.Decided, 'addon', 'An owner or admin added or declined a requested add-on.',
    addonDecidedDataSchema, { requestId: '00000000-0000-4000-8000-000000000001',
      decidedBy: 'admin', outcome: AddonOutcome.Declined, reason: existingServiceExplanation }),
];

/** Confirm Server saved a change for the named person on this request stream. */
export function validAddonEvent(event: EventEnvelope): boolean
{
  if (event.type !== AddonEventType.Requested && event.type !== AddonEventType.Decided) {
    return true;
  }
  const schema = event.type === AddonEventType.Requested
    ? addonRequestedDataSchema : addonDecidedDataSchema;
  const parsed = schema.safeParse(event.data);
  if (!parsed.success) {
    return false;
  }
  const data = parsed.data;
  const actor = 'requestedBy' in data ? data.requestedBy : data.decidedBy;
  return event.subject === `addon-${data.requestId}` && event.source === EventSource.Server &&
    event.principal?.kind === PrincipalKind.Human && event.principal.id === actor && !event.report;
}
