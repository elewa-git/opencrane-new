/**
 * @file Explain the outcome of one history row from its supporting records.
 *
 * The projection saves the outcome for filtering, and the history reader shows it. Both use this
 * summary so that a filter and the row it finds agree.
 */
import { z } from 'zod';
import { auditResponseSchema } from '@opencrane/protocol-record-history';
import type { AuditRow } from '@opencrane/protocol-record-history/types';
import { maintenanceOutcome, observedOutcome, reportedSettlement } from '@opencrane/projections-audit-outcomes';
import { routineIsAnchor, routineOutcome } from '@opencrane/projections-audit-links/routines';
import { DecisionOutcome } from '@opencrane/events-decisions';
import { EffectEventType } from '@opencrane/events-effects';
import { egressObserved } from '@opencrane/events-egress/observations';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { MaintenanceEventType } from '@opencrane/events-memory-records';

import type { Entry } from './models/audit-entry.model.ts';

type PublicRecord = AuditRow['records'][number];

/** Name the answers that a permission check can record. */
const decisions = z.enum(DecisionOutcome);

/** Show that no permission decision was saved for this row. */
const notRecorded = 'not_recorded';

/** Check the saved details before any of them are shown. */
function publicRecord(entry: Entry): PublicRecord
{
  return auditResponseSchema.shape.rows.element.shape.records.element.parse(entry.metadata);
}

/** Put the earliest record first. */
function byPosition(left: PublicRecord, right: PublicRecord)
{
  return left.position - right.position;
}

/** Recognise a report of what a call or web request actually did. */
function isObservedEffect(record: PublicRecord)
{
  return record.type === EffectEventType.Observed || record.type === egressObserved;
}

/** Recognise the final charge. */
function isSettlement(record: PublicRecord)
{
  return record.type === BudgetEventType.Settled;
}

/** Recognise money held before a call. */
function isReservation(record: PublicRecord)
{
  return record.type === BudgetEventType.Reserved;
}

/**
 * Build the history summary from all available signals so paginating the supporting records
 * cannot change the reported outcome.
 */
export function explain(anchor: Entry, entries: Entry[], signals: Entry[],
  hasMoreEvidence: boolean): AuditRow
{
  const records = [anchor, ...entries].map(publicRecord);
  records.sort(byPosition);
  const summaryEntries = new Map<string, Entry>();
  for (const entry of [anchor, ...signals]) summaryEntries.set(entry.event_id, entry);
  const summaryRecords = Array.from(summaryEntries.values(), publicRecord);
  summaryRecords.sort(byPosition);
  const savedDecision = decisions.safeParse(anchor['decision']);
  const decision = savedDecision.data ?? notRecorded;
  const effect = summaryRecords.findLast(isObservedEffect);
  const settlement = summaryRecords.findLast(isSettlement);
  const reservation = summaryRecords.find(isReservation);
  const outcome = observedOutcome(decision, summaryRecords, effect, settlement);
  let safeOutcome = anchor['event_type'] === MaintenanceEventType.Recorded
    ? maintenanceOutcome(records[0]!) : outcome;
  if (routineIsAnchor(String(anchor['event_type']))) {
    const state = routineOutcome(summaryRecords);
    safeOutcome = state.outcome;
    records[0] = { ...records[0]!, routineState: state.state };
  }
  return auditResponseSchema.shape.rows.element.parse({
    id: anchor['public_id'] ?? anchor.event_id, decision, outcome: safeOutcome, records,
    ...(hasMoreEvidence ? { hasMoreEvidence } : {}),
    requestId: anchor.request_id ?? undefined, permitId: anchor.permit_id ?? undefined,
    conversationId: anchor.conversation_id ?? undefined, turnId: anchor.turn_id ?? undefined,
    requesterId: anchor.requester_id ?? undefined, contextDigest: anchor['context_digest'] ?? undefined,
    reservedCents: reservation ? 0 : undefined, settledCents: reportedSettlement(settlement) });
}
