/** @file Check the common fields around each saved event before a reader uses its data. */
import { z } from 'zod';

import { id, requestReferenceSchema } from '@opencrane/events-fields';

/** Distinguish commands, background confirmations and permission decisions during replay. */
export const EventSource = {
  /** Identify policy events written when a silo installs its built-in tools. */
  Installation: 'opencrane-installation',
  /** Record a member's command after Server has checked the session and access. */
  Server: 'opencrane-server',
  /** Confirm a saved answer from the welcome worker. */
  Ops: 'opencrane-ops',
  /** Record a permission decision or the outcome of a tool dispatch. */
  Models: 'models',
  /** Record a report sent by the assistant through its Computer connection. */
  ComputerBridge: 'computer-bridge',
  /** Record a personal assistant or Computer created by the lifecycle worker. */
  Lifecycle: 'opencrane-lifecycle',
  /** Confirm that the background worker has removed the old Memory revision. */
  Worker: 'opencrane-worker',
} as const;

/** Name who caused a saved change without granting access to the affected resource. */
export const PrincipalKind = {
  /** A person issued the command. */
  Human: 'human',
  /** An assistant acted for a person or group. */
  Agent: 'agent',
  /** A service recorded the change without a person issuing a command. */
  System: 'system',
} as const;

/** Identify the system worker allowed to record a personal assistant assignment. */
export const computerLifecyclePrincipal = 'computer-lifecycle';

/** Select the writer from the common schema before a domain checks the event payload. */
type RecordedWriter = Pick<z.infer<ReturnType<typeof eventEnvelopeSchema>>, 'source' | 'principal'>;

/** Match the recorded Models worker identity. Callers must also check the stream and operation. */
export function isModelsWorker(event: RecordedWriter): boolean
{
  return event.source === EventSource.Models &&
    event.principal?.kind === PrincipalKind.System &&
    event.principal.id === EventSource.Models;
}

const optionalId = id.optional();
const principalKinds = Object.values(PrincipalKind);

/** Check the optional identifiers that connect a request to its related records. */
export const correlationIdsSchema = z.strictObject({
  request: requestReferenceSchema.optional(),
  conversation: optionalId,
  turn: optionalId,
  permit: optionalId,
  reservation: optionalId,
  approval: optionalId,
});

/** Identify the person, agent or system that caused an event when one was recorded. */
export const principalSchema = z.strictObject({
  id,
  kind: z.enum(principalKinds),
});

const integer = z.int();
const digestText = z.string();
const reportReceipt = z.strictObject({
  sequence: integer.positive(),
  digest: digestText.regex(/^[a-f0-9]{64}$/u),
});

const maximumEarlierReports = 63;
const earlierReports = z.array(reportReceipt);
const nonEmptyReports = earlierReports.min(1);
const reportWindow = nonEmptyReports.max(maximumEarlierReports);
const reportFields = reportReceipt.extend({
  computerId: id,
  preceding: reportWindow.optional(),
});
const report = reportFields.refine(orderedReports);

/** Require earlier report receipts to precede the current sequence in increasing order. */
function orderedReports(value: z.infer<typeof reportFields>)
{
  let previous = 0;
  for (const receipt of value.preceding ?? [])
  {
    if (receipt.sequence <= previous || receipt.sequence >= value.sequence)
      return false;
    previous = receipt.sequence;
  }
  return true;
}

/** Combine shared metadata checks with the payload schema owned by an event definition. */
export function eventEnvelopeSchema<DataSchema extends z.ZodType>(dataSchema: DataSchema)
{
  return z.strictObject({
    // JetStream uses this stable id as Nats-Msg-Id to recognise a retried append.
    id,
    type: id,
    // Earlier records have no command id. Later keys apply to one principal and subject.
    commandId: optionalId,
    source: id,
    time: z.iso.datetime({ offset: true }),
    // The CloudEvents subject identifies the stream within the customer silo.
    subject: id,
    silo: id,
    principal: principalSchema.optional(),
    correlation: correlationIdsSchema.default({}),
    report: report.optional(),
    data: dataSchema,
  });
}
