/** @file Join checked delegation outcomes to their saved parents for the audit history. */
import { z } from 'zod';

import { sha256Hex } from '@opencrane/events-digest';
import {
  DelegationEventType,
  delegationStartedDataSchema,
  delegationCompletedDataSchema,
} from '@opencrane/events-computers/delegation';
import { parseEventByType } from '@opencrane/events/parse';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { auditRecordSchema } from '@opencrane/protocol-record-history';
import type { AuditRecord } from '@opencrane/protocol-record-history/types';
import type { Query } from '@opencrane/projections/db';
import { safeAuditId } from './audit-links.ts';

const invalidDelegation = 'Invalid delegation audit event';
const joinStatus = auditRecordSchema.shape.joinStatus.unwrap();
const moneyStatus = auditRecordSchema.shape.moneyStatus.unwrap();
const effectStatus = auditRecordSchema.shape.effectStatus.unwrap();
const text = z.string();
const generation = z.int();
const startSchema = z.strictObject({
  delegationId: text,
  rootId: text,
  assistantId: text,
  generation: generation.positive(),
  conversationId: text,
  parentDelegationId: text.optional(),
});

type Start = z.infer<typeof startSchema>;
type StartRow = {
  metadata: z.core.util.JSONType;
  event_id: string;
  position: string | number;
};
type DelegationStart = Extract<z.output<typeof delegationStartedDataSchema>, { version: 1 }>;
type DelegationCompletion = Extract<z.output<typeof delegationCompletedDataSchema>, { version: 1 }>;
type ModernDelegation = DelegationStart | DelegationCompletion;
type SavedStart = Start & { eventId: string; position: number };

/** Keep only the start fields needed to match a completion or its parent. */
function delegationStartMetadata(start: DelegationStart): Start
{
  const metadata = {
    delegationId: start.delegationId,
    rootId: start.rootId,
    assistantId: start.assistantId,
    generation: start.generation,
    conversationId: start.conversationId,
    parentDelegationId: start.parentDelegationId,
  };
  return startSchema.parse(metadata);
}

/** Index the public id and the lookup that finds an earlier start in this silo. */
export async function createDelegationAuditIndexes(db: Query): Promise<void>
{
  await db.query('ALTER TABLE audit_entries ADD COLUMN IF NOT EXISTS public_id TEXT');
  await db.query('CREATE UNIQUE INDEX IF NOT EXISTS audit_public_id ON audit_entries (silo, public_id)');
  await db.query(`CREATE INDEX IF NOT EXISTS audit_delegation_start
    ON audit_entries (silo, (metadata->>'delegationId'), position)
    WHERE event_type = 'delegation.started'`);
}

/** Save the checked start for later joins without showing it as a separate audit entry. */
export async function saveDelegationStart(db: Query, event: EventEnvelope,
  data: DelegationStart, position: number): Promise<void>
{
  const start = delegationStartMetadata(data);
  await db.query(`INSERT INTO audit_entries
    (silo,event_id,position,anchor,metadata,recorded_at,event_type,public_id)
    VALUES ($1,$2,$3,FALSE,$4,$5,$6,$7) ON CONFLICT (silo,event_id) DO NOTHING`,
  [event.silo, event.id, position, JSON.stringify(start), event.time, event.type,
    delegationPublicId(event.id)]);
}

/** Give the audit reader a stable reference that conceals the internal event id. */
export function delegationPublicId(eventId: string): string
{
  return sha256Hex(eventId);
}

/** Ignore older formats and reject invalid delegation records before writing to the audit table. */
export function modernDelegationData(event: EventEnvelope): ModernDelegation | undefined
{
  if (event.type !== DelegationEventType.Started &&
      event.type !== DelegationEventType.Completed)
    return;
  const parsed = parseEventByType(event);
  if (!parsed.success) {
    throw new Error(invalidDelegation);
  }
  const data = event.type === DelegationEventType.Started
    ? delegationStartedDataSchema.parse(event.data)
    : delegationCompletedDataSchema.parse(event.data);
  if (!('version' in data))
    return;
  if (event.source !== EventSource.Server ||
      event.principal?.kind !== PrincipalKind.System ||
      event.principal.id !== EventSource.Server ||
      event.subject !== `delegation-${data.delegationId}`) {
    throw new Error(invalidDelegation);
  }
  return data;
}

/** Use the earliest start and withhold the link if the stored fields are missing or invalid. */
async function savedStart(db: Query, silo: string,
  delegationId: string): Promise<SavedStart | undefined>
{
  const result = await db.query<StartRow>(
    `SELECT metadata, event_id, position FROM audit_entries
      WHERE silo = $1 AND event_type = 'delegation.started'
      AND metadata->>'delegationId' = $2 ORDER BY position LIMIT 1`, [silo, delegationId]);
  const row = result.rows[0];
  if (!row)
    return;
  const data = startSchema.safeParse(row.metadata);
  if (!data.success)
    return;
  return { ...data.data, eventId: row.event_id, position: Number(row.position) };
}

/** Show the outcome but omit links when a saved parent belongs to a different task or Computer. */
export async function delegationMetadata(
  db: Query,
  event: EventEnvelope,
  outcome: DelegationCompletion | undefined,
): Promise<Partial<AuditRecord>>
{
  if (!outcome)
    return {};
  const start = await savedStart(db, event.silo, outcome.delegationId);
  const base: Partial<AuditRecord> = { executionOutcome: outcome.outcome,
    executionReason: outcome.reason,
    moneyStatus: moneyStatus.value,
    effectStatus: effectStatus.value,
    joinStatus: joinStatus.enum.unavailable,
    terminalEventId: safeAuditId(outcome.terminalEvidence.eventId),
    terminalPosition: outcome.terminalEvidence.position };
  if (!start)
    return base;
  const parent = start.parentDelegationId
    ? await savedStart(db, event.silo, start.parentDelegationId) : undefined;
  if (start.parentDelegationId && (!parent || parent.rootId !== start.rootId ||
      parent.assistantId !== start.assistantId || parent.generation !== start.generation)) {
    return base;
  }
  return { ...base, delegationId: safeAuditId(start.delegationId),
    startEventId: safeAuditId(start.eventId), startPosition: start.position,
    parentDelegationId: safeAuditId(start.parentDelegationId), rootId: safeAuditId(start.rootId),
    assistantId: safeAuditId(start.assistantId), delegationGeneration: start.generation,
    childConversationId: safeAuditId(start.conversationId),
    parentConversationId: safeAuditId(parent?.conversationId), joinStatus: joinStatus.enum.current };
}
