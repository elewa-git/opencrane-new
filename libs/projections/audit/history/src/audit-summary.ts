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

import type { Entry } from './models/audit-entry.model.ts';

/**
 * Build the history summary from all available signals so paginating the supporting records
 * cannot change the reported outcome.
 */
export function explain(anchor: Entry, entries: Entry[], signals: Entry[],
  hasMoreEvidence: boolean): AuditRow
{
  const records = [anchor, ...entries].map(entry => auditResponseSchema.shape.rows.element
    .shape.records.element.parse(entry.metadata)).sort((left, right) => left.position - right.position);
  const summaryEntries = new Map<string, Entry>();
  for (const entry of [anchor, ...signals]) summaryEntries.set(entry.event_id, entry);
  const summaryRecords = [...summaryEntries.values()].map(entry => auditResponseSchema.shape.rows
    .element.shape.records.element.parse(entry.metadata))
    .sort((left, right) => left.position - right.position);
  const decision = z.enum(['allow', 'ask', 'deny']).safeParse(anchor['decision']).data ?? 'not_recorded';
  const effect = summaryRecords.findLast(r => r.type === 'effect.observed' || r.type === 'egress.observed');
  const settlement = summaryRecords.findLast(r => r.type === 'budget.settled');
  const reservation = summaryRecords.find(r => r.type === 'budget.reserved');
  const outcome = observedOutcome(decision, summaryRecords, effect, settlement);
  let safeOutcome = anchor['event_type'] === 'memory.maintenance_recorded'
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
