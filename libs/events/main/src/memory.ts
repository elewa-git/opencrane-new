/** @file Validate memory revisions, removal requests and nightly maintenance records. */
import { MemoryChangeEventType, MemoryCorrectionReason } from '@opencrane/events-memory-changes';
import { DIGEST_EXAMPLE } from '@opencrane/events-definitions/example';
import { recordIdSchema } from '@opencrane/events-fields/ids';
/// <reference lib="dom" />
import { z } from 'zod';
import { eventEnvelopeSchema, EventSource, PrincipalKind } from '@opencrane/events-envelope';

const identifier = recordIdSchema;
const scopeKind = z.enum(['person', 'assistant_notes', 'group']);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const revision = z.int().positive();
const encoder = new TextEncoder();
const identityFields = {
  scopeId: digest, scopeKind, ownerId: identifier, memoryId: identifier, revision,
};
const revisionIdentity = z.strictObject({ silo: identifier, ...identityFields });
/** Identify one revision by its silo, owner, scope and memory ID. */
export type MemoryIdentity = z.infer<typeof revisionIdentity>;
/** Check the complete identity before looking up a stored revision. */
export const memoryRevisionIdentitySchema = revisionIdentity;

const source = z.union([
  z.strictObject({ conversationId: identifier, messageId: identifier }),
  z.strictObject({ memberId: identifier, commandId: identifier }),
]);
const dependency = z.strictObject({ scopeId: digest, memoryId: identifier, revision });
const base64Pattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;
const ciphertextLength = z.string().min(40).max(5500);
const ciphertext = ciphertextLength.regex(base64Pattern);
const memoryWrittenV1Schema = z.strictObject({
  schemaVersion: z.literal(1), ...identityFields, revision: z.literal(1),
  kind: z.enum(['fact', 'preference']), pinned: z.boolean(), expiresAt: z.iso.datetime().nullable(),
  sources: z.array(source).max(8), dependsOn: z.array(dependency).max(32),
  ciphertext, keyId: z.string().regex(/^key:[a-f0-9]{64}$/u),
});
// Preserve old encrypted values without guessing who may read them.
const legacyWritten = z.strictObject({
  scopeId: z.string().min(1), memoryId: z.string().min(1),
  ciphertext: z.string().min(16).regex(base64Pattern),
  keyId: z.string().regex(/^key:[A-Za-z0-9_-]+$/u),
});
/** Check the current payload for a new memory before it is saved. */
export const memoryWrittenDataSchema = memoryWrittenV1Schema;
const replayWritten = z.union([memoryWrittenV1Schema, legacyWritten]);
type WrittenEvent = z.infer<typeof writtenEnvelope> | z.infer<typeof correctedEnvelope>;
/** Check the scope, dependencies, dates and encoded size of a versioned memory. */
function validWritten(event: WrittenEvent): boolean {
  const data = event.data;
  if (!('schemaVersion' in data)) {
    return true;
  }
  const identityValue = { ...dataIdentity(data), silo: event.silo };
  const identity = memoryRevisionIdentitySchema.safeParse(identityValue);
  if (!identity.success || event.subject !== `scope-${data.scopeId}`) {
    return false;
  }
  const identifiers = [event.id, event.commandId, event.principal?.id];
  for (const value of identifiers) {
    if (!identifier.safeParse(value).success) {
      return false;
    }
  }
  if (data.kind === 'preference' && data.scopeKind !== 'person') {
    return false;
  }
  const dependencies = new Set<string>();
  for (const entry of data.dependsOn) {
    const reference = JSON.stringify([entry.memoryId, entry.revision]);
    if (entry.scopeId !== data.scopeId || dependencies.has(reference)) {
      return false;
    }
    dependencies.add(reference);
  }
  if (data.expiresAt !== null && Date.parse(data.expiresAt) <= Date.parse(event.time)) {
    return false;
  }
  const encoded = encoder.encode(JSON.stringify(event));
  return encoded.byteLength <= 16384;
}
/** Take revision fields from the payload so the envelope can supply the silo. */
function dataIdentity(data: Omit<MemoryIdentity, 'silo'>) {
  return {
    scopeId: data.scopeId, scopeKind: data.scopeKind, ownerId: data.ownerId,
    memoryId: data.memoryId, revision: data.revision,
  };
}
const writtenEnvelope = eventEnvelopeSchema(replayWritten);
const writtenType = writtenEnvelope.extend({ type: z.literal(MemoryChangeEventType.Written) });
/** Read a saved memory while preserving support for records from before versioning. */
export const memoryWrittenEventSchema = writtenType
  .refine(validWritten, 'Invalid memory scope, metadata or event size');
const correctionReasons = Object.values(MemoryCorrectionReason);
const memoryCorrectedV1Schema = memoryWrittenV1Schema.extend({
  revision, expectedRevision: revision,
  supersedes: z.strictObject({ memoryId: identifier, revision }),
  reason: z.enum(correctionReasons),
});
/** Accept a current correction or the earlier payload used during replay. */
export const memoryCorrectedDataSchema = z.union([legacyWritten, memoryCorrectedV1Schema]);
const correctedEnvelope = eventEnvelopeSchema(memoryCorrectedDataSchema);
/** Require a correction to replace the prior revision without depending on itself. */
function validCorrection(event: z.infer<typeof correctedEnvelope>): boolean {
  const data = event.data;
  if (!('schemaVersion' in data)) {
    return true;
  }
  for (const dependency of data.dependsOn) {
    if (dependency.memoryId === data.memoryId) {
      return false;
    }
  }
  return data.revision === data.expectedRevision + 1 &&
    data.supersedes.memoryId === data.memoryId &&
    data.supersedes.revision === data.expectedRevision && validWritten(event);
}
const correctedType = correctedEnvelope.extend({ type: z.literal(MemoryChangeEventType.Corrected) });
/** Check that the corrected memory and the revision it replaces agree. */
export const memoryCorrectedEventSchema = correctedType.refine(validCorrection);
/** Read either a new memory or a correction when retrieving its saved value. */
export const memoryValueEventSchema = z.union([memoryWrittenEventSchema, memoryCorrectedEventSchema]);
/** Parse a value event and return null for older entries without a revision identity. */
export function memoryWrittenIdentity(event: unknown): MemoryIdentity | null {
  const parsed = memoryValueEventSchema.parse(event);
  if (!('schemaVersion' in parsed.data)) {
    return null;
  }
  return { silo: parsed.silo, ...dataIdentity(parsed.data) };
}
/** Show the registry a valid payload for the first revision of a memory. */
export const memoryWrittenExample = {
  schemaVersion: 1 as const, scopeId: 'ca3b6d1eb866aa1997171bb3b7b62773416f9a1e48cb93c21001df93d26e85b0',
  scopeKind: 'person' as const, ownerId: 'alice', memoryId: 'memory_1', revision: 1 as const,
  kind: 'fact' as const, pinned: false, expiresAt: null, sources: [], dependsOn: [],
  ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', keyId: `key:${'a'.repeat(64)}`,
};

/** Accept only the agreed one euro limit for nightly maintenance. */
function acceptsNightlyCap(acceptedCapCents: number): boolean {
  return acceptedCapCents === 100;
}
const integerCents = z.int().nonnegative();
const acceptedNightlyCap = integerCents.refine(acceptsNightlyCap, 'Accept exactly 100 cents');

/** Check who pays for maintenance and which assistant may work on this scope. */
export const memoryMaintenanceBoundDataSchema = z.strictObject({
  scopeId: digest, scopeKind, ownerId: identifier, memberId: identifier,
  assistantId: identifier, payingGroupId: identifier, enabled: z.boolean(),
  acceptedCapCents: acceptedNightlyCap, revision,
});

/** Identify the revision a member asked to forget and the revision that replaces it. */
export const memoryForgottenDataSchema = z.strictObject({
  schemaVersion: z.literal(1), ...identityFields, expectedRevision: revision,
});
const legacyForgotten = z.strictObject({ scopeId: z.string().min(1), memoryId: z.string().min(1) });
const replayForgotten = z.union([memoryForgottenDataSchema, legacyForgotten]);
const forgottenEnvelope = eventEnvelopeSchema(replayForgotten);
/** Check the scope and next revision before replaying a request to forget a memory. */
function validForgotten(event: z.infer<typeof forgottenEnvelope>): boolean {
  const data = event.data;
  if (!('schemaVersion' in data)) {
    return true;
  }
  const identifiers = [event.id, event.commandId, event.principal?.id];
  for (const value of identifiers) {
    if (!identifier.safeParse(value).success) {
      return false;
    }
  }
  const size = encoder.encode(JSON.stringify(event)).byteLength;
  return event.subject === `scope-${data.scopeId}` &&
    data.revision === data.expectedRevision + 1 && size <= 16384;
}
const forgottenType = forgottenEnvelope.extend({ type: z.literal(MemoryChangeEventType.Forgotten) });
/** Read the removal record even if the earlier memory value has already been deleted. */
export const memoryForgottenEventSchema = forgottenType
  .refine(validForgotten, 'Invalid memory tombstone');

const cleanupData = z.strictObject({
  schemaVersion: z.literal(1), scopeId: digest, scopeKind, ownerId: identifier,
  changeId: identifier, outcome: z.enum(['completed', 'unavailable']),
  failureCode: z.enum(['retry_exhausted']).optional(),
});
/** Require a failure code only when cleanup could not finish. */
function validCleanupData(data: z.infer<typeof cleanupData>): boolean {
  if (data.outcome === 'unavailable') return data.failureCode === 'retry_exhausted';
  return data.failureCode === undefined;
}
/** Validate the recorded result of cleaning up a memory change. */
export const memoryCleanupRecordedDataSchema = cleanupData.refine(validCleanupData);
const cleanupEnvelope = eventEnvelopeSchema(memoryCleanupRecordedDataSchema);
/** Accept cleanup only from the system worker on the matching scope stream. */
function validCleanup(event: z.infer<typeof cleanupEnvelope>): boolean {
  return event.subject === `scope-${event.data.scopeId}` &&
    event.source === EventSource.Worker && event.principal?.kind === PrincipalKind.System &&
    event.principal.id === EventSource.Worker && identifier.safeParse(event.id).success &&
    event.commandId === event.id;
}
const cleanupType = cleanupEnvelope.extend({ type: z.literal(MemoryChangeEventType.CleanupRecorded) });
/** Check the worker’s cleanup record before using it to complete a change. */
export const memoryCleanupRecordedEventSchema = cleanupType.refine(validCleanup);

/** Identify the two records that describe a scope's nightly review and who agreed to it. */
export const MaintenanceEventType = {
  /** Claim the night or save its preparation result. */
  Recorded: 'memory.maintenance_recorded',
  /** Record the assistant, payer and limit the member accepted. */
  Bound: 'memory.maintenance_bound',
} as const;

/** Accept preparation requests only from the scheduler, never from a recorded result. */
export const nightlySource = 'opencrane-nightly';

/** Tell a scheduler request apart from a completed review or refusal. */
export const MaintenanceAction = {
  /** An earlier scheduler left this night for the dispatcher. */
  Due: 'due',
  /** The worker secured the allowance and selected a provider. */
  Prepared: 'prepared',
  /** The review could not proceed with the recorded inputs. */
  Refused: 'refused',
  /** The time window closed or a previous night still owns the scope. */
  Missed: 'missed',
  /** The review reached every recorded change and needs no more work. */
  NoChanges: 'no_changes',
} as const;

/** Explain why the scheduler or preparation worker could not complete a review. */
export const MaintenanceReason = {
  /** Retain the scheduler's request until the installation can prepare it. */
  QualificationBlocked: 'qualification_blocked',
  /** The selection arrived too late to claim this night. */
  WindowMissed: 'window_missed',
  /** Another night still holds this scope. */
  Overlap: 'overlap',
  /** The member changed the assistant, payer or access settings. */
  BindingChanged: 'binding_changed',
  /** The saved input no longer matches the selected revisions. */
  InputChanged: 'input_changed',
  /** No eligible provider could handle the review. */
  ProviderUnavailable: 'provider_unavailable',
  /** Other work already holds this scope. */
  ScopeOccupied: 'scope_occupied',
  /** Current permission could not be checked. */
  AccessUnavailable: 'access_unavailable',
  /** The member or assistant lacks the required access. */
  AccessDenied: 'access_denied',
  /** The writer could not grant the allowance. */
  BudgetUnavailable: 'budget_unavailable',
  /** No price was available for the selected model. */
  PriceUnavailable: 'price_unavailable',
} as const;

const reasons = z.enum(MaintenanceReason);

const maintenanceReference = z.strictObject({
  memoryId: identifier, revision, expiresAt: z.iso.datetime().nullable(),
  position: z.int().positive(),
});
const maintenanceRecord = z.strictObject({
  scopeId: digest, nightId: digest, batchKey: digest, inputRevision: digest,
  scopeKind: scopeKind.optional(), publicReference: z.string().regex(/^[a-f0-9]{32}$/u).optional(),
  date: z.iso.date(), bindingRevision: revision, memberId: identifier,
  acceptedCapCents: acceptedNightlyCap, intendedAt: z.iso.datetime(), selectedAt: z.iso.datetime(),
  inputRefs: z.array(maintenanceReference).max(32),
  reviewedPosition: z.int().nonnegative().optional(),
  action: z.enum(MaintenanceAction),
  reason: reasons.nullable(),
  rootId: digest.optional(),
  model: identifier.optional(),
  providerId: identifier.optional(),
});
type MaintenanceRecord = z.infer<typeof maintenanceRecord>;

/** Include earlier due records and scheduler requests waiting for qualification. */
export function needsNightlyPreparation(run: MaintenanceRecord): boolean
{
  return run.action === MaintenanceAction.Due ||
    run.reason === MaintenanceReason.QualificationBlocked;
}

/** Confirm a prepared run has its budget root, provider and model. */
function hasPreparedFields(data: MaintenanceRecord) {
  return data.rootId !== undefined && data.model !== undefined &&
    data.providerId !== undefined;
}

/** Detect preparation details on runs that did not reach preparation. */
function hasAnyPreparedField(data: MaintenanceRecord) {
  return data.rootId !== undefined || data.model !== undefined ||
    data.providerId !== undefined;
}

/** Check that the review reached every input before recording that nothing changed. */
function validNoChanges(data: MaintenanceRecord) {
  if (data.reason !== null || data.reviewedPosition === undefined) {
    return false;
  }
  for (const reference of data.inputRefs) {
    if (reference.position > data.reviewedPosition) {
      return false;
    }
  }
  return true;
}

/** Check the scheduled time and require just the details for this stage of a run. */
function validRun(data: MaintenanceRecord) {
  if (data.intendedAt !== `${data.date}T02:00:00.000Z`) {
    return false;
  }
  if (data.action !== MaintenanceAction.Prepared && hasAnyPreparedField(data)) {
    return false;
  }
  if (data.action !== MaintenanceAction.NoChanges && data.reviewedPosition !== undefined) {
    return false;
  }
  if (data.action === MaintenanceAction.Due) {
    return data.reason === null;
  }
  if (data.action === MaintenanceAction.Prepared) {
    return data.reason === null && hasPreparedFields(data);
  }
  if (data.action === MaintenanceAction.NoChanges) {
    return validNoChanges(data);
  }
  if (data.action === MaintenanceAction.Refused) {
    return data.reason !== null && data.reason !== MaintenanceReason.WindowMissed &&
      data.reason !== MaintenanceReason.Overlap;
  }
  return data.reason === MaintenanceReason.WindowMissed || data.reason === MaintenanceReason.Overlap;
}
/** Validate a nightly maintenance record before updating the history of a scope. */
export const memoryMaintenanceRecordedDataSchema = maintenanceRecord.refine(validRun);

/** Show a nightly review that found no changes and needed no model request. */
export const maintenanceRecordedExample: MaintenanceRecord = {
  scopeId: memoryWrittenExample.scopeId,
  nightId: DIGEST_EXAMPLE,
  batchKey: DIGEST_EXAMPLE,
  inputRevision: DIGEST_EXAMPLE,
  date: '2026-10-12',
  bindingRevision: 1,
  memberId: 'alice',
  acceptedCapCents: 100,
  intendedAt: '2026-10-12T02:00:00.000Z',
  selectedAt: '2026-10-12T02:00:00.000Z',
  inputRefs: [],
  reviewedPosition: 0,
  action: MaintenanceAction.NoChanges, reason: null,
};
