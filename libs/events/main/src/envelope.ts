/** @file Check the common fields around each saved event before a reader uses its data. */
import { z } from 'zod';

/** Identify the writers whose records an approval reader needs to distinguish. */
export const EventSource = {
  /** Record a member's command after Server has checked the session and access. */
  Server: 'opencrane-server',
  /** Record a permission decision or the outcome of a tool dispatch. */
  Models: 'models',
} as const;

/** Check the optional identifiers that connect a request to its related records. */
export const correlationIdsSchema = z
  .object({
    request: z.string().regex(/^[\w:.-]{1,300}$/u).optional(),
    conversation: z.string().min(1).optional(),
    turn: z.string().min(1).optional(),
    permit: z.string().min(1).optional(),
    reservation: z.string().min(1).optional(),
    approval: z.string().min(1).optional(),
  })
  .strict();

/** Link events for one conversation, turn, permit, reservation or approval. */
export type CorrelationIds = z.infer<typeof correlationIdsSchema>;

/** Identify the person, agent or system that caused an event when one was recorded. */
export const principalSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['human', 'agent', 'system']),
  })
  .strict();

/** Describe the cause of a saved change without implying permission to make another. */
export type Principal = z.infer<typeof principalSchema>;

const reportReceipt = z.object({ sequence: z.int().positive(),
  digest: z.string().regex(/^[a-f0-9]{64}$/u) }).strict();
const report = reportReceipt.extend({ computerId: z.string().min(1),
  preceding: z.array(reportReceipt).min(1).max(63).optional() }).strict().refine(orderedReports);
/** Require earlier report receipts to precede the current sequence in increasing order. */
function orderedReports(value: z.infer<typeof reportReceipt> & {
  preceding?: z.infer<typeof reportReceipt>[] | undefined;
}) {
  let previous = 0;
  for (const receipt of value.preceding ?? []) {
    if (receipt.sequence <= previous || receipt.sequence >= value.sequence) return false;
    previous = receipt.sequence;
  }
  return true;
}

/** Combine shared metadata checks with the payload schema owned by an event definition. */
export function eventEnvelopeSchema<DataSchema extends z.ZodType>(dataSchema: DataSchema) {
  return z
    .object({
      // The event's own id. NATS JetStream uses this as `Nats-Msg-Id` for
      // deduplication, so it must be stable and unique per event.
      id: z.string().min(1),
      // The event type, in past tense, e.g. "member.joined".
      type: z.string().min(1),
      // Stable caller key, scoped to principal and subject; absent in older events.
      commandId: z.string().min(1).optional(),
      // Which part of the system appended this event, e.g. "opencrane-server".
      source: z.string().min(1),
      // When the event happened, as an ISO 8601 timestamp with an offset.
      time: z.iso.datetime({ offset: true }),
      // The stream this event belongs to, e.g. "member-alice". This is the
      // CloudEvents "subject" field, and matches the catalogue's stream ids.
      subject: z.string().min(1),
      // Which customer silo this event belongs to.
      silo: z.string().min(1),
      principal: principalSchema.optional(),
      correlation: correlationIdsSchema.default({}),
      report: report.optional(),
      data: dataSchema,
    })
    .strict();
}

/** Use the event definition’s schema to recover the type of a checked payload. */
export type EventEnvelope<DataSchema extends z.ZodType = z.ZodUnknown> = z.infer<
  ReturnType<typeof eventEnvelopeSchema<DataSchema>>
>;

// Reuse the record check when replaying a long stream. Never cache a parsed payload.
const eventFieldsSchema = z.record(z.string(), z.unknown());

/** Reject non-object payloads before a caller reads individual event fields. */
export function data(event: Pick<EventEnvelope, 'data'>): Record<string, unknown>
{
  return eventFieldsSchema.parse(event.data);
}

/** Keep invalid records distinct from failures in the fields a reader needs. */
export function readEventFields<Shape extends z.core.$ZodShape>(
  event: Pick<EventEnvelope, 'data'>,
  schema: z.ZodObject<Shape>,
)
{
  return schema.safeParse(eventFieldsSchema.parse(event.data));
}
