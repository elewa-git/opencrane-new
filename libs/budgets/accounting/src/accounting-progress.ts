/** @file Link a saved resolution to its current charge without hiding the original decision. */

import { z } from 'zod';

import { EffectEventType } from '@opencrane/events-effects';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { Query } from '@opencrane/projections/db';
import { CallEvidence } from '@opencrane/protocol-models-spending/values';
import { AccountingCheck, AuditActorKind, auditRecordSchema } from '@opencrane/protocol-record-history';
import type { AuditRecord } from '@opencrane/protocol-record-history/types';

import { budgetProjectionVersion, spendingPageTimeoutMs } from './accounting.types.ts';

const number = z.coerce.number();
const integer = number.int();
const nonnegative = integer.nonnegative();
const position = nonnegative.safe();
const callEvidence = z.enum(Object.values(CallEvidence));
const text = z.string();
const nullableText = text.nullable();
const source = auditRecordSchema.shape.source.enum;
const evidence = auditRecordSchema.shape.status.enum;
const snapshotSchema = z.object({
  permitId: recordIdSchema, metadata: auditRecordSchema,
  version: integer.min(budgetProjectionVersion), sequence: position, generation: position,
  callSilo: nullableText, reservationId: nullableText,
  callPermitId: nullableText, callPosition: position.nullable(),
  heldCents: position.nullable(), settledCents: position.nullable(),
  state: callEvidence.nullable(),
});
type CurrentAccounting = NonNullable<AuditRecord['currentAccounting']>;

/** Only add accounting details to a recorded resolution by a person. */
function checkedResolution(record: AuditRecord): boolean
{
  return record.type === EffectEventType.Resolved && record.savedOutcome !== undefined &&
    record.actor?.kind === AuditActorKind.Person && record.source === source.authoritative &&
    record.status === evidence.recorded;
}

/** Check the original reservation and the current projection in one database snapshot. */
async function readAccounting(db: Query, silo: string, record: AuditRecord,
  deadline: number): Promise<CurrentAccounting>
{
  const checkedAt = new Date().toISOString();
  try {
    // Read the call and its progress together so a rebuild cannot mix two versions.
    // Reuse the permit binding checked when the resolution entered the audit table.
    const result = await db.query(`SELECT a.permit_id AS "permitId", a.metadata,
        v.version, p.sequence, g.generation, c.silo AS "callSilo",
        c.reservation_id AS "reservationId", c.permit_id AS "callPermitId",
        c.position AS "callPosition", c.held_cents AS "heldCents",
        c.settled_cents AS "settledCents", c.evidence AS state
      FROM audit_entries a
      JOIN projection_versions v ON v.name = 'model-budgets'
      JOIN projection_checkpoints p ON p.name = v.name
      JOIN projection_generations g ON g.name = v.name
      LEFT JOIN model_budget_calls c ON c.silo = a.silo AND c.reservation_id = a.permit_id
      WHERE a.silo = $1 AND a.event_id = $2 AND a.position = $3`,
    [silo, record.eventId, record.position], { deadline });
    const parsed = snapshotSchema.safeParse(result.rows[0]);
    if (!parsed.success || !checkedResolution(parsed.data.metadata)) {
      return { status: AccountingCheck.Unavailable, checkedAt };
    }
    const row = parsed.data;
    const progress = { checkedAt, sequence: row.sequence, generation: row.generation };
    if (row.sequence < record.position || row.callSilo === null) {
      return { status: AccountingCheck.Applying, ...progress };
    }
    if (row.callSilo !== silo || row.reservationId !== row.permitId ||
        row.callPermitId !== row.permitId || row.callPosition === null ||
        row.callPosition > row.sequence || row.heldCents === null || row.state === null) {
      return { status: AccountingCheck.Unavailable, checkedAt };
    }
    // Describe current money only. Equal amounts and positions prove no causal link.
    return { status: AccountingCheck.Current, ...progress, state: row.state,
      heldCents: row.heldCents, settledCents: row.settledCents };
  } catch {
    // Keep the saved choice readable without exposing database errors or private data.
    return { status: AccountingCheck.Unavailable, checkedAt };
  }
}

/** Share the two-second lookup deadline across the whole page of audit records. */
export async function readAccountingProgress(db: Query, silo: string, records: AuditRecord[])
{
  const deadline = performance.now() + spendingPageTimeoutMs;
  for (const record of records) {
    if (checkedResolution(record)) {
      record.currentAccounting = await readAccounting(db, silo, record, deadline);
    }
  }
}
