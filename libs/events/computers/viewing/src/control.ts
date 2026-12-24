/** @file Check requests, pauses and leases for a member controlling a Computer. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { id as nonEmptyId } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Identify each saved change from the request for control to the last input. */
export const TakeoverEvent = {
  /** The caller could not take control. The Computer stays as it was. */
  Refused: 'takeover.refused',
  /** The requester asked the Computer to stop accepting new work. */
  Requested: 'takeover.requested',
  /** The executor has exited but the desktop may still be active. */
  Pausing: 'takeover.pausing',
  /** The supervisor confirmed that work has stopped. */
  Paused: 'takeover.paused',
  /** The deadline to stop work passed. */
  Failed: 'takeover.failed',
  /** The member started sending input. Earlier records omit the lease. */
  Started: 'takeover.started',
  /** The same member kept control within the original time limit. */
  Renewed: 'takeover.renewed',
  /** The member asked the proxy to stop accepting input. */
  ReturnRequested: 'takeover.return_requested',
  /** The session finished. Earlier records omit the closure receipt. */
  Ended: 'takeover.ended',
  /** The proxy could not confirm delivery of the last input. */
  ClosureUnknown: 'takeover.closure_unknown',
} as const;

/** Explain why the member could not take control. */
export const TakeoverRefusal = {
  /** Only the person who requested the work can take control. */
  RequesterOnly: 'requester_only',
  /** The current state of the Computer prevents this change of control. */
  ControlConflict: 'control_conflict',
} as const;

/** Explain why the Computer is preparing for control or why preparation failed. */
export const TakeoverPreparation = {
  /** The member who requested the work asked to take control. */
  Requested: 'requester_requested',
  /** The deadline passed before the Computer confirmed that all work had stopped. */
  PauseTimeout: 'pause_timeout',
} as const;

/** Record that the executor exited before the bridge checked the desktop. */
export const executorExited = 'exited';

/** State whether the supervisor has proved that the Computer stopped work. */
export const QuietProof = {
  /** The executor exited but proof for the whole desktop is still missing. */
  Unavailable: 'unavailable',
  /** The supervisor confirmed that no work remains active. */
  Complete: 'complete',
} as const;

/** Explain why the proxy stopped accepting input for this lease. */
export const TakeoverEndReason = {
  /** The member returned control to the assistant. */
  Returned: 'returned',
  /** The member lost the connection to the desktop. */
  Disconnect: 'disconnect',
  /** The time allowed for the lease ran out. */
  Expired: 'expired',
  /** The member lost permission to send input. */
  Revoked: 'revoked',
  /** The desktop proxy failed during the session. */
  ProxyFailure: 'proxy_failure',
  /** The running Computer no longer matches the one named on the lease. */
  GenerationLost: 'generation_lost',
} as const;

const maxIdLength = 200;
const maxRequestedTurns = 10_000;
const maxBridgeTurns = 64;
const id = nonEmptyId.max(maxIdLength);
const integer = z.int();
const text = z.string();
const turns = z.array(id);
const refusalReasons = Object.values(TakeoverRefusal);
const endReasons = Object.values(TakeoverEndReason);

/** Keep refused attempts separate from the Computer state and private request text. */
export const takeoverRefusedDataSchema = z.strictObject({
  attemptId: recordIdSchema,
  actorId: recordIdSchema,
  conversationId: recordIdSchema,
  inputDigest: text.regex(/^[a-f0-9]{64}$/u),
  reason: z.enum(refusalReasons),
});

/** Bind the request for control to a member, a Computer generation and affected turns. */
export const takeoverRequestedDataSchema = z.strictObject({
  assistantId: id,
  computerId: id,
  generation: integer.positive(),
  podUid: id,
  conversationId: id,
  requesterId: id,
  requesterEventId: id,
  takeoverId: id,
  leaseId: id,
  reason: z.literal(TakeoverPreparation.Requested),
  affectedTurnIds: turns.max(maxRequestedTurns),
});

const pauseIdentity = takeoverRequestedDataSchema.pick({
  assistantId: true,
  computerId: true,
  generation: true,
  podUid: true,
  takeoverId: true,
  affectedTurnIds: true,
});

/** Record executor exit while the supervisor still needs to confirm that work has stopped. */
export const takeoverPausingDataSchema = pauseIdentity.extend({
  affectedTurnIds: turns.max(maxBridgeTurns),
  bridgeEpoch: id,
  supervisorEpoch: id,
  executionProof: z.literal(executorExited),
  quietProof: z.literal(QuietProof.Unavailable),
});

const pauseReceipt = takeoverPausingDataSchema.omit({ executionProof: true });

/** Record proof that the Computer has stopped work before enabling desktop input. */
export const takeoverPausedDataSchema = pauseReceipt.extend({
  quietProof: z.literal(QuietProof.Complete),
});

/** Keep the full request even if the affected turns exceed the bridge limit. */
export const takeoverFailedDataSchema = pauseIdentity.extend({
  reason: z.literal(TakeoverPreparation.PauseTimeout),
});

const leaseRequest = takeoverRequestedDataSchema.omit({ reason: true });

/** Require the quiet receipt and the original expiry before a member takes control. */
export const takeoverStartedLeaseDataSchema = leaseRequest.extend({
  writerSessionId: id,
  proxyInstanceId: id,
  expiresAt: z.iso.datetime(),
  originalExpiresAt: z.iso.datetime(),
  quietReceiptId: id,
});

/** Identify the same writer and retain the original expiry when renewing a lease. */
export const takeoverRenewedDataSchema = takeoverStartedLeaseDataSchema.pick({
  assistantId: true,
  computerId: true,
  generation: true,
  podUid: true,
  conversationId: true,
  requesterId: true,
  requesterEventId: true,
  takeoverId: true,
  leaseId: true,
  writerSessionId: true,
  proxyInstanceId: true,
  expiresAt: true,
  originalExpiresAt: true,
});

/** Identify the writer to close when the member asks to return control. */
export const takeoverReturnRequestedDataSchema = takeoverRenewedDataSchema.omit({
  expiresAt: true,
  originalExpiresAt: true,
  proxyInstanceId: true,
});

/** Check the reason supplied with a confirmed or unconfirmed closure. */
export const takeoverEndReasonSchema = z.enum(endReasons);

/** Require proof that input stopped and record whether new work can start. */
export const takeoverEndedWithProofDataSchema = takeoverReturnRequestedDataSchema.extend({
  reason: takeoverEndReasonSchema,
  closureReceiptId: id,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  canStartNewWork: z.boolean(),
});

/** Record a requested return when the proxy cannot prove the final delivery. */
export const takeoverClosureUnknownDataSchema = takeoverReturnRequestedDataSchema.extend({
  requestedEndReason: takeoverEndReasonSchema,
});

const refusedExample = {
  attemptId: 'attempt_1',
  actorId: 'member_1',
  conversationId: 'conv_1',
  inputDigest: 'a'.repeat(64),
  reason: TakeoverRefusal.RequesterOnly,
};
const requestExample: z.output<typeof takeoverRequestedDataSchema> = {
  assistantId: 'asst_1',
  computerId: 'computer_1',
  generation: 1,
  podUid: 'pod_1',
  conversationId: 'conv_1',
  requesterId: 'mem_1',
  requesterEventId: 'msg_1',
  takeoverId: 'control_1',
  leaseId: 'lease_1',
  reason: TakeoverPreparation.Requested,
  affectedTurnIds: ['turn_1'],
};
const pauseExample = {
  assistantId: 'asst_1',
  computerId: 'computer_1',
  generation: 1,
  podUid: 'pod_1',
  takeoverId: 'control_1',
  affectedTurnIds: ['turn_1'],
};
const receiptExample = { ...pauseExample, bridgeEpoch: 'bridge_1', supervisorEpoch: 'supervisor_1' };
const pausingExample: z.output<typeof takeoverPausingDataSchema> = {
  ...receiptExample,
  executionProof: executorExited,
  quietProof: QuietProof.Unavailable,
};
const completeExample = { ...receiptExample, quietProof: QuietProof.Complete };
const timeoutExample: z.output<typeof takeoverFailedDataSchema> = {
  ...pauseExample,
  reason: TakeoverPreparation.PauseTimeout,
};
const { reason: _reason, affectedTurnIds: _turns, ...leaseExample } = requestExample;
const returnExample = { ...leaseExample, writerSessionId: 'socket_1' };
const renewedExample = {
  ...returnExample,
  proxyInstanceId: 'proxy_1',
  expiresAt: '2026-10-01T12:01:00.000Z',
  originalExpiresAt: '2026-10-01T12:02:00.000Z',
};
const unconfirmedExample = { ...returnExample, requestedEndReason: TakeoverEndReason.Disconnect };

const refused = event(TakeoverEvent.Refused, 'view',
  'An authenticated control attempt was refused. Existing work and control are unchanged.',
  takeoverRefusedDataSchema, refusedExample);
const requested = event(TakeoverEvent.Requested, 'computer',
  'The requester recorded computer-wide control intent. New work is refused.',
  takeoverRequestedDataSchema, requestExample);
const pausing = event(TakeoverEvent.Pausing, 'computer',
  'The bridge denied work and the root supervisor confirmed executor exit. Control stays closed.',
  takeoverPausingDataSchema, pausingExample);
const paused = event(TakeoverEvent.Paused, 'computer',
  'The bridge and root supervisor proved quiet. Work and control stay closed.',
  takeoverPausedDataSchema, completeExample);
const failed = event(TakeoverEvent.Failed, 'computer',
  'The pause deadline expired. Work and control stay closed.',
  takeoverFailedDataSchema, timeoutExample);
const renewed = event(TakeoverEvent.Renewed, 'computer',
  'The current requester renewed the same writer lease.',
  takeoverRenewedDataSchema, renewedExample);
const returned = event(TakeoverEvent.ReturnRequested, 'computer',
  'The requester asked to close writer input. Agent work remains paused.',
  takeoverReturnRequestedDataSchema, returnExample);
const unconfirmed = event(TakeoverEvent.ClosureUnknown, 'computer',
  'Writer input was closed locally, but its final delivery could not be proved.',
  takeoverClosureUnknownDataSchema, unconfirmedExample);

/** Register control changes that use the same format for all recorded versions. */
export const takeoverEvents = [
  refused, requested, pausing, paused, failed, renewed, returned, unconfirmed,
];
