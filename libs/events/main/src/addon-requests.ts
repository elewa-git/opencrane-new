import { z } from 'zod';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { event } from '@opencrane/events-definitions';
import { recordIdSchema } from '@opencrane/events-fields/ids';

const trimmedText = storageSafeTextSchema.trim();
const requiredText = trimmedText.min(1);
const requestName = requiredText.max(200);
const requestPurpose = requiredText.max(2000);
const declineReason = requiredText.max(500);
const webUrl = z.url();
const boundedWebUrl = webUrl.max(2048);
const httpUrl = boundedWebUrl.regex(/^https?:\/\//iu);
const safeLink = storageSafeTextSchema.pipe(httpUrl);
const optionalLink = safeLink.optional();

export const addonRequestInputSchema = z.strictObject({
  requestId: z.uuid(),
  name: requestName,
  purpose: requestPurpose,
  link: optionalLink,
});
const added = z.strictObject({ outcome: z.literal('added'), serverId: recordIdSchema });
const declined = z.strictObject({ outcome: z.literal('declined'),
  reason: declineReason });
export const addonDecisionInputSchema = z.discriminatedUnion('outcome', [added, declined]);
export const addonRequestedDataSchema = addonRequestInputSchema.extend({
  requestedBy: recordIdSchema,
});
const decisionIdentity = { requestId: z.uuid(), decidedBy: recordIdSchema };
export const addonDecidedDataSchema = z.discriminatedUnion('outcome', [
  added.extend(decisionIdentity), declined.extend(decisionIdentity),
]);
export const addonRequestEvents = [
  event('addon.requested', 'addon', 'A member asked for an add-on; nothing is enabled.',
    addonRequestedDataSchema, { requestId: '00000000-0000-4000-8000-000000000001',
      name: 'Calendar', purpose: 'Plan my week', requestedBy: 'alice' }),
  event('addon.decided', 'addon', 'An owner or admin added or declined a requested add-on.',
    addonDecidedDataSchema, { requestId: '00000000-0000-4000-8000-000000000001',
      decidedBy: 'admin', outcome: 'declined', reason: 'Already available' }),
];

export function validAddonEvent(event: EventEnvelope): boolean {
  if (event.type !== 'addon.requested' && event.type !== 'addon.decided') {
    return true;
  }
  const schema = event.type === 'addon.requested'
    ? addonRequestedDataSchema : addonDecidedDataSchema;
  const parsed = schema.safeParse(event.data);
  if (!parsed.success) {
    return false;
  }
  const data = parsed.data;
  const actor = 'requestedBy' in data ? data.requestedBy : data.decidedBy;
  return event.subject === `addon-${data.requestId}` && event.source === 'opencrane-server' &&
    event.principal?.kind === 'human' && event.principal.id === actor && !event.report;
}
