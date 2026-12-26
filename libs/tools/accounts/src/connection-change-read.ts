/** @file Recover a member’s original save, rotation or revocation receipt without reading a key. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { verifiedBearerAccount } from '@opencrane/tools-credentials-profiles/account';
import { z } from 'zod';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import {
  connectionRevokedDataSchema, ProfileControl, ProfileEventType,
} from '@opencrane/events-connections/profiles';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { foldConnection } from '@opencrane/models/bearer-connections';
import { history } from '@opencrane/event-store/event-history';
import { readActiveMember } from '@opencrane/people/member-authority';

const id = recordIdSchema;
const referenceSchema = z.strictObject({ serverId: id, profileId: id, changeRef: id });
const identitySchema = z.object({ userId: id, serverId: id, profile: id });
const operationSchema = z.object({ operationId: z.unknown().optional() });
const activationSchema = z.object({ activation: operationSchema });
const savedSchema = connectionCreatedDataSchema.required({ activation: true });
const revokedSchema = connectionRevokedDataSchema.required({ reason: true, expectedSequence: true });
const receiptSchema = z.strictObject({
  status: z.literal('confirmed'), changeRef: id, eventId: z.string().regex(/^[0-9a-f]{64}$/u),
  eventType: z.enum(['connection.created', 'connection.refreshed', ProfileEventType.Revoked]),
  recordedAt: z.iso.datetime(), sequence: z.int().positive(),
  action: z.enum(['create', 'rotate', ProfileControl.Revoke]), generation: z.int().positive().nullable(),
  identityStatus: z.enum(['unverified', 'verified']),
});
type Reference = z.infer<typeof referenceSchema>;

/** Read the original local change, without making a claim about current usability. */
export async function readOwnConnectionChange(store: EventStore, binding: Binding,
  memberId: string, raw: unknown) {
  const reference = referenceSchema.parse(raw);
  id.parse(memberId);
  const subject = `connection-${memberId}-${reference.serverId}-${reference.profileId}`;
  let result: z.infer<typeof receiptSchema> | null = null;
  let failure: Error | undefined;
  try {
    const rows = await history(store, subject, binding.silo, performance.now() + 10_000);
    result = originalReceipt(rows, binding.silo, subject, memberId, reference);
  } catch (error) {
    failure = new Error('Change history unavailable', { cause: error });
  }
  // Check membership after loading or failure so removal takes precedence over either result.
  await readActiveMember(store, binding, memberId);
  if (failure) {
    throw failure;
  }
  return result;
}

/** Confirm the saved request only when one event matches the original member and change. */
function originalReceipt(rows: StoredEvent[], silo: string, subject: string,
  memberId: string, reference: Reference) {
  const operationId = connectionOperationId(silo, subject, reference.changeRef);
  let original: StoredEvent | undefined;
  for (const row of rows) {
    if (!matchesProfile(row, silo, subject, memberId, reference)) {
      return null;
    }
    if (mentionsOperation(row, operationId, reference.changeRef)) {
      // Reject duplicate or conflicting records, including a closure for this operation.
      if (original) {
        return null;
      }
      original = row;
    }
  }
  if (!original) {
    return null;
  }
  const event = original.event;
  if (event.id !== operationId || event.commandId !== reference.changeRef ||
      event.source !== 'opencrane-server' || event.principal?.kind !== 'human' ||
      event.principal.id !== memberId) {
    return null;
  }
  const index = rows.indexOf(original);
  const preceding = rows.slice(0, index);
  const facts = operationFacts(original, preceding, memberId);
  if (!facts) {
    return null;
  }
  const identityStatus = originalIdentityStatus(event.data);
  const receipt = receiptSchema.safeParse({ status: 'confirmed', changeRef: reference.changeRef,
    eventId: event.id, eventType: event.type, recordedAt: event.time,
    sequence: original.sequence, ...facts, identityStatus });
  return receipt.success ? receipt.data : null;
}
/** Require the requested member, silo, service and profile on every record. */
function matchesProfile(row: StoredEvent, silo: string, subject: string,
  memberId: string, reference: Reference) {
  const identity = identitySchema.safeParse(row.event.data);
  return row.event.subject === subject && row.event.silo === silo && identity.success &&
    identity.data.userId === memberId && identity.data.serverId === reference.serverId &&
    identity.data.profile === reference.profileId;
}
/** Find possible matches and conflicts even when the event closed an operation. */
function mentionsOperation(row: StoredEvent, operationId: string, changeRef: string) {
  const operation = operationSchema.safeParse(row.event.data);
  const activation = activationSchema.safeParse(row.event.data);
  return row.event.id === operationId || row.event.commandId === changeRef ||
    (operation.success && operation.data.operationId === operationId) ||
    (activation.success && activation.data.activation.operationId === operationId);
}
/** Verify the saved action against the profile immediately before the change. */
function operationFacts(row: StoredEvent, preceding: StoredEvent[], memberId: string) {
  const previous = foldConnection(preceding);
  if (row.sequence <= previous.sequence) {
    return null;
  }
  if (row.event.type === ProfileEventType.Revoked) {
    const parsed = revokedSchema.safeParse(row.event.data);
    if (!parsed.success || parsed.data.revokedBy !== memberId ||
        parsed.data.expectedSequence !== previous.sequence ||
        previous.status !== 'saved_unverified') {
      return null;
    }
    return { action: ProfileControl.Revoke, generation: null };
  }
  const parsed = savedSchema.safeParse(row.event.data);
  const throughOriginal = [...preceding, row];
  const saved = foldConnection(throughOriginal);
  if (!parsed.success || saved.status !== 'saved_unverified') {
    return null;
  }
  const action = row.event.type === 'connection.created' ? 'create' : 'rotate';
  return { action, generation: parsed.data.activation.generation };
}

/** Report only the verification recorded in the original bearer save. */
function originalIdentityStatus(data: unknown) {
  const saved = savedSchema.safeParse(data);
  const verified = saved.success && verifiedBearerAccount(saved.data.activation) !== undefined;
  return verified ? 'verified' : 'unverified';
}
