import { z } from 'zod';
import type { EventEnvelope } from './envelope.ts';
import { event } from './definition.ts';
import { recordIdSchema } from './ids.ts';

export const addonRequestInputSchema = z.strictObject({
  requestId: z.uuid(),
  name: z.string().trim().min(1).max(200),
  purpose: z.string().trim().min(1).max(2000),
  link: z.url().max(2048).regex(/^https?:\/\//iu).optional(),
});
const added = z.strictObject({ outcome: z.literal('added'), serverId: recordIdSchema });
const declined = z.strictObject({ outcome: z.literal('declined'),
  reason: z.string().trim().min(1).max(500) });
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
  if (event.type !== 'addon.requested' && event.type !== 'addon.decided') return true;
  const schema = event.type === 'addon.requested'
    ? addonRequestedDataSchema : addonDecidedDataSchema;
  const data = schema.parse(event.data);
  const actor = 'requestedBy' in data ? data.requestedBy : data.decidedBy;
  return event.subject === `addon-${data.requestId}` && event.source === 'opencrane-server' &&
    event.principal?.kind === 'human' && event.principal.id === actor && !event.report;
}
