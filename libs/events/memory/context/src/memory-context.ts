/** @file Check references to memories used by a private turn without storing their text. */

import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { EventSource, eventEnvelopeSchema } from '@opencrane/events-envelope';
import { recordIdSchema } from '@opencrane/events-fields/ids';

import {
  MemoryContextAction, MemoryContextEventType, MemoryContextReason, MemoryDelivery,
} from './values.ts';

const maximumRecordBytes = 16_384;
const maximumReferences = 32;
const maximumRecallReferences = 20;
const maximumScopes = 3;
const text = z.string();
const whole = z.int();
const nonNegative = whole.nonnegative();
const positive = whole.positive();
const digest = text.regex(/^[a-f0-9]{64}$/u);
const reference = z.strictObject({
  scopeId: digest, memoryId: recordIdSchema, revision: positive,
});
const position = z.strictObject({ scopeId: digest, position: nonNegative });
const deliveries = z.enum(Object.values(MemoryDelivery));
const references = z.array(reference);
const positions = z.array(position);
const recordSchema = z.strictObject({
  conversationId: recordIdSchema,
  turnId: recordIdSchema,
  requesterId: recordIdSchema,
  assistantId: recordIdSchema,
  computerId: recordIdSchema,
  generation: positive,
  threadId: recordIdSchema,
  inputGeneration: recordIdSchema,
  action: z.enum(Object.values(MemoryContextAction)),
  delivery: deliveries.nullable(),
  callDigest: digest.nullable(),
  dispatchDigest: digest.nullable(),
  additions: references.max(maximumReferences),
  scopePositions: positions.max(maximumScopes),
  projectionGeneration: recordIdSchema,
  byteCount: nonNegative.max(maximumRecordBytes),
  hasOmissions: z.boolean(),
  reason: z.enum(Object.values(MemoryContextReason)),
});

/** Describe the references and delivery details recorded for one turn. */
type MemoryContextRecord = z.infer<typeof recordSchema>;

/** Reject delivery details that do not belong to the recorded action. */
export const memoryContextRecordedDataSchema = recordSchema.refine(validAction);

/** Require both call digests for Recall and neither for ordinary delivery. */
function validLoad(data: MemoryContextRecord)
{
  const recall = data.delivery === MemoryDelivery.Recall;
  return data.delivery !== null && data.reason === MemoryContextReason.None &&
    (!recall || data.additions.length <= maximumRecallReferences) &&
    (data.callDigest !== null) === recall && (data.dispatchDigest !== null) === recall;
}

/** Allow only a completed load to record the references sent to the assistant. */
function validAction(data: MemoryContextRecord)
{
  if (data.action === MemoryContextAction.Loaded)
  {
    return validLoad(data);
  }
  if (data.delivery !== null || data.callDigest !== null || data.dispatchDigest !== null ||
      data.additions.length !== 0 || data.byteCount !== 0 || data.hasOmissions)
  {
    return false;
  }
  if (data.action === MemoryContextAction.Prepared)
  {
    return data.reason === MemoryContextReason.None;
  }
  if (data.action === MemoryContextAction.Ended)
  {
    return data.reason === MemoryContextReason.Ended;
  }
  return data.reason !== MemoryContextReason.None && data.reason !== MemoryContextReason.Ended;
}

const envelope = eventEnvelopeSchema(memoryContextRecordedDataSchema);
const encoder = new TextEncoder();

/** Accept a bounded server record from its own conversation and reject Computer reports. */
function validWriter(saved: z.infer<typeof envelope>)
{
  const encoded = JSON.stringify(saved);
  const bytes = encoder.encode(encoded);
  return saved.type === MemoryContextEventType.Recorded &&
    saved.subject === `conversation-${saved.data.conversationId}` &&
    saved.source === EventSource.Server && saved.report === undefined &&
    bytes.byteLength <= maximumRecordBytes;
}

/** Check the saved conversation event before replaying changes to a turn’s context. */
export const memoryContextRecordedEventSchema = envelope.refine(validWriter);

const example: MemoryContextRecord = {
  conversationId: 'chat', turnId: 'turn',
  requesterId: 'alice', assistantId: 'assistant', computerId: 'computer', generation: 1,
  threadId: 'thread', inputGeneration: 'context', action: MemoryContextAction.Prepared,
  delivery: null, callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
  projectionGeneration: 'projection', byteCount: 0, hasOmissions: false,
  reason: MemoryContextReason.None,
};

/** Register the private turn context record with an example that contains no memory text. */
export const memoryContextEvent = event(MemoryContextEventType.Recorded, 'conversation',
  'The server recorded memory references for one private turn without saving text.',
  memoryContextRecordedDataSchema, example);

/** Require the original writer and conversation before trusting a saved turn or its revisions. */
export function readRecordedContext(encoded: string)
{
  return memoryContextRecordedEventSchema.parse(JSON.parse(encoded));
}
