import { recordIdSchema } from '@opencrane/events/ids';
/* Keep audit field selection beside its readers. */
/* eslint max-lines: ["error", { max: 545, skipBlankLines: true, skipComments: true }] */
import { z } from 'zod';
import { effectResolvedDataSchema } from '@opencrane/events';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { MemberRole, memberRoleSchema } from '@opencrane/events-people-membership';
import type { EventEnvelope } from '@opencrane/events/envelope';
import { auditReasons, auditResponseSchema, auditDetailSchema } from '@opencrane/protocol-record-history';
import type { AuditRow, AuditRecord, AuditFilter, AuditDetailFilter } from '@opencrane/protocol-record-history/types';
import type { Query } from './db.ts';
import type { Projection } from './runner.ts';
import { publicationAuditData, publicationMetadata } from './audit-publication.ts';
import { createDelegationAuditIndexes, delegationMetadata, delegationPublicId,
  modernDelegationData, saveDelegationStart } from './audit-delegation.ts';
import { auditIdentifier as identifier, auditLinks, isDispatchEvent,
  dispatchStatus, safeAuditId as safeId, commandRef, visibleEventId } from './audit-links.ts';
import { maintenanceAuditData, maintenanceAnchor, maintenanceMetadata,
  maintenanceStatus } from './audit-maintenance.ts';
import { maintenanceOutcome, observedOutcome, reportedSettlement } from './audit-outcomes.ts';
import { routineAuditData, routineIsAnchor, routineMetadata, routineOutcome,
  routineReference } from './audit-routines.ts';
import { familyCondition, prefixCondition } from './audit-filters.ts';
export { readAuditOwnershipConfirmation } from './audit-outcomes.ts';

// Free text never enters this projection, including approval reasons and tool arguments.
const auditPrefixes = [
  // Record decisions and effects with fields chosen for the audit view.
  'decision.',
  'effect.',
  // Record approval and connection changes without private review text.
  'approval.',
  'mcp.',
  'connection.',
  'egress.',
  'takeover.',
  // These event families expose safe lifecycle summaries.
  'team.',
  'ownership.',
  'assistant.',
  'grant.',
  'delegation.',
  // Keep only the reviewed metadata from these events, never their schedules or keys.
  'budget.',
  'provider.',
  'model.',
  'routine.',
];
const auditTypes = new Set([
  // Security and gateway records explain refused or observed work.
  'tool.approval_requested',
  'tool.dispatch_started',
  'tool.dispatch_recorded',
  'credential.released',
  'security.alert_raised',
  'gateway.observation_recorded',
  // These exact types are the safe computer and membership summaries.
  'agent.command_ran',
  'agent.file_changed',
  'member.invited',
  'member.command_refused',
  'member.joined',
  'member.role_changed',
  'member.ownership_confirmed',
  'member.removed',
  'computer.claimed',
  'silo.owner_bootstrapped',
  'computer.ready',
  'computer.suspended',
  'computer.resumed',
  'computer.lost',
  'computer.retired',
  'conversation.child_result_published',
  'memory.maintenance_recorded',
]);
export function isAuditEventType(type: string): boolean {
  if (auditTypes.has(type)) {
    return true;
  }
  for (const prefix of auditPrefixes) {
    if (type.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}
function auditData(event: EventEnvelope): Record<string, unknown> | undefined {
  const dataSchema = z.record(z.string(), z.unknown());
  if (event.type === 'agent.command_ran') {
    const data = dataSchema.parse(event.data);
    const { view: _view, ...safeData } = data;
    return safeData;
  }
  if (event.type === 'memory.maintenance_recorded') {
    return maintenanceAuditData(event);
  }
  if (event.type.startsWith('routine.')) {
    return routineAuditData(event);
  }
  if (event.type.startsWith('delegation.')) {
    return modernDelegationData(event);
  }
  if (event.type === 'conversation.child_result_published') {
    return publicationAuditData(event);
  }
  if (event.type === 'effect.resolved') {
    return resolutionData(event);
  }
  if (isDispatchEvent(event.type)) {
    const definition = getEventDefinition(event.type)!;
    const dispatchSchema = definition.dataSchema;
    const parseResult = dispatchSchema.safeParse(event.data);
    if (!parseResult.success) {
      // Keep rejected arguments, replies and credentials out of projection errors.
      throw new Error('Invalid dispatch audit event');
    }
    return dataSchema.parse(parseResult.data);
  }
  return dataSchema.parse(event.data);
}
function resolutionData(event: EventEnvelope): Record<string, unknown> {
  const parsed = effectResolvedDataSchema.safeParse(event.data);
  if (!parsed.success) {
    // Keep private evidence and rejected fields out of projection errors.
    throw new Error('Invalid resolution audit event');
  }
  const data = parsed.data;
  if (event.source !== 'opencrane-server' || event.subject !== `effect-${data.permitId}` ||
      data.reservationId !== data.permitId || event.principal?.kind !== 'human' ||
      event.principal.id !== data.resolvedBy || !recordIdSchema.safeParse(data.resolvedBy).success ||
      !recordIdSchema.safeParse(data.permitId).success) {
    throw new Error('Invalid resolution audit event');
  }
  return data;
}
const amount = (value: unknown) => z.number().int().nonnegative().safe().safeParse(value).data;
interface Entry extends Record<string, unknown> {
  event_id: string; position: string | number; request_id: string | null; permit_id: string | null; approval_id: string | null;
  conversation_id: string | null; turn_id: string | null; requester_id: string | null; metadata: unknown;
}
const verifiedActorFields: Record<string, string> = {
  'effect.resolved': 'resolvedBy',
  'budget.ceiling_set': 'setBy',
  'mcp.tool_mode_set': 'setBy',
  'member.invited': 'invitedBy',
  'member.role_changed': 'changedBy',
  'member.removed': 'removedBy',
  'team.created': 'createdBy',
  'ownership.transferred': 'transferredBy',
  'ownership.stepped_down': 'memberId',
  'takeover.requested': 'requestedBy',
  'takeover.refused': 'actorId',
  'conversation.child_result_published': 'publishedBy',
  'routine.run_stop_requested': 'actorId',
};
function actor(event: EventEnvelope, data: Record<string, unknown>): AuditRecord['actor'] {
  const principal = event.principal;
  if (!principal) return { kind: 'unverified' };
  const principalId = safeId(principal.id);
  if (principal.kind === 'system') return { kind: 'system', ...(principalId ? { id: principalId } : {}) };
  if (principal.kind === 'agent') return { kind: 'agent', ...(principalId ? { id: principalId } : {}) };
  const fieldName = verifiedActorFields[event.type];
  const verifiedField = fieldName ? data[fieldName] : undefined;
  if (principalId && verifiedField === principalId) return { kind: 'person', id: principalId };
  return { kind: 'unverified' };
}
function publicAuditId(event: EventEnvelope, data: Record<string, unknown>,
  anchor: boolean): string | null {
  if (event.type === 'delegation.completed') return delegationPublicId(event.id);
  if (event.type === 'memory.maintenance_recorded' && anchor) {
    return String(data['publicReference']);
  }
  if (routineIsAnchor(event.type) && anchor) return routineReference(event.id);
  return null;
}
function invitationMetadata(event: EventEnvelope, data: Record<string, unknown>) {
  if (!['member.invited', 'member.command_refused'].includes(event.type)) {
    return {};
  }
  const operation = z.enum(['invite', 'join']).safeParse(data['operation']).data;
  const role = memberRoleSchema.safeParse(data['role']).data;
  return {
    memberId: safeId(data['memberId']), invitationId: safeId(data['invitationId']),
    operation, role,
  };
}
function membershipMetadata(event: EventEnvelope, data: Record<string, unknown>): Partial<AuditRecord> {
  const memberId = safeId(data['memberId']);
  switch (event.type) {
    case 'member.joined':
      return { operation: 'join', memberId, role: memberRoleSchema.safeParse(data['role']).data,
        invitationId: safeId(data['invitationId']) };
    case 'member.removed':
      return { operation: 'remove', memberId };
    case 'member.role_changed':
      return { operation: 'role_change', memberId,
        previousRole: memberRoleSchema.safeParse(data['previousRole']).data,
        newRole: memberRoleSchema.safeParse(data['newRole']).data };
    case 'ownership.transferred': {
      if (data['awaitingConfirmation'] === true) {
        return { operation: 'transfer_intent', memberId };
      }
      return { operation: 'appointment', memberId, newRole: MemberRole.Owner };
    }
    case 'member.ownership_confirmed':
      return { operation: 'ownership_confirmation', memberId, newRole: MemberRole.Owner,
        appointmentId: safeId(data['appointmentId']) };
    case 'ownership.stepped_down':
      return {
        operation: 'step_down',
        memberId,
        previousRole: MemberRole.Owner,
        newRole: MemberRole.Admin,
      };
    default:
      return {};
  }
}
function isDestinationRule(event: EventEnvelope) {
  return ['egress.destination_allowed', 'egress.destination_revoked',
    'egress.domains_set'].includes(event.type);
}
function auditSource(event: EventEnvelope): AuditRecord['source'] {
  if (event.type === 'decision.recorded') return 'decision';
  if (event.type === 'effect.resolved') {
    return 'authoritative';
  }
  if (event.type === 'tool.dispatch_recorded') {
    return 'gateway';
  }
  if (isDestinationRule(event)) return 'authoritative';
  if (/^(effect|gateway|egress)\./u.test(event.type)) return 'gateway';
  if (event.type.startsWith('agent.')) return 'computer';
  return 'authoritative';
}
function takeoverMetadata(event: EventEnvelope, data: Record<string, unknown>) {
  if (!event.type.startsWith('takeover.')) return {};
  const turns = z.array(identifier).safeParse(data['affectedTurnIds']).data;
  const generation = z.int().positive().safeParse(data['generation']).data;
  return { computerId: safeId(data['computerId']), generation,
    takeoverId: safeId(data['takeoverId']), leaseId: safeId(data['leaseId']),
    requesterEventId: safeId(data['requesterEventId']), affectedTurnCount: turns?.length };
}
function eventStatus(event: EventEnvelope, data: Record<string, unknown>): AuditRecord['status'] {
  let status: AuditRecord['status'] | undefined = z.enum([
    'allow', 'ask', 'deny', 'success', 'error', 'unknown', 'not_dispatched',
  ]).safeParse(data['outcome']).data;
  if (isDispatchEvent(event.type)) status = dispatchStatus(data['outcome']);
  if (event.type === 'memory.maintenance_recorded') status = maintenanceStatus(data);
  if (event.type === 'routine.occurrence_skipped' ||
      event.type === 'routine.occurrences_missed') return 'not_dispatched';
  if (event.type === 'routine.run_finished' && data['outcome'] === 'failed') return 'error';
  if (event.type === 'routine.run_finished' && data['outcome'] === 'succeeded' &&
      data['resultReference'] !== undefined && Number.isSafeInteger(data['settledCents'])) {
    return 'success';
  }
  if (event.type.startsWith('routine.')) status = 'unknown';
  if (event.type === 'effect.uncertain') return 'unknown';
  return status ?? 'recorded';
}
function metadata(event: EventEnvelope, d: Record<string, unknown>, position: number): AuditRecord {
  let reason: AuditRecord['reason'];
  if (event.type !== 'delegation.completed' && typeof d['reason'] === 'string') {
    reason = Object.entries(auditReasons).find(([code]) => code === d['reason'])?.[1] ??
      'Recorded reason withheld';
  }
  const cents = amount(d['amountCents'] ?? d['settledCents']);
  const digest = commandRef(event);
  let savedOutcome: AuditRecord['savedOutcome'];
  if (event.type === 'effect.resolved') {
    savedOutcome = z.enum(['settled', 'released']).parse(d['outcome']);
  }
  return { ...invitationMetadata(event, d), ...takeoverMetadata(event, d),
    ...membershipMetadata(event, d), ...publicationMetadata(event, d),
    ...(event.type === 'memory.maintenance_recorded' ? maintenanceMetadata(d) : {}),
    ...(event.type.startsWith('routine.') ? routineMetadata(event, d) : {}),
    // Keep a saved money choice separate from observations and budget settlement.
    savedOutcome,
    eventId: visibleEventId(event, d),
    type: event.type, position, recordedAt: event.time,
    actor: actor(event, d), ...(digest ? { commandRef: digest } : {}),
    source: auditSource(event),
    status: eventStatus(event, d),
    ...(reason ? { reason } : {}), ...(cents !== undefined ? { amountCents: cents } : {}) };
}
export const auditTrail: Projection = {
  name: 'audit',
  async create(db) {
    await db.query(`CREATE TABLE IF NOT EXISTS audit_entries (
      silo TEXT NOT NULL, event_id TEXT NOT NULL, position BIGINT NOT NULL, anchor BOOLEAN NOT NULL,
      request_id TEXT, permit_id TEXT, approval_id TEXT, conversation_id TEXT, turn_id TEXT, requester_id TEXT,
      decision TEXT, context_digest TEXT, metadata JSONB NOT NULL, PRIMARY KEY (silo, event_id))`);
    for (const column of ['recorded_at TIMESTAMPTZ', 'event_type TEXT',
      'actor_id TEXT', 'outcome TEXT']) {
      await db.query(`ALTER TABLE audit_entries ADD COLUMN IF NOT EXISTS ${column}`);
    }
    await createDelegationAuditIndexes(db);
    for (const column of ['recorded_at', 'actor_id', 'outcome']) {
      await db.query(`CREATE INDEX IF NOT EXISTS audit_${column}
        ON audit_entries (silo, ${column}, position DESC)`);
    }
    // Keep the index and prefix comparisons in the same bytewise order on every host.
    await db.query(`CREATE INDEX IF NOT EXISTS audit_event_type_bytewise
      ON audit_entries (silo, event_type COLLATE "C", position DESC)`);
    await db.query('DROP INDEX IF EXISTS audit_event_type');
    await db.query(`CREATE INDEX IF NOT EXISTS audit_ownership_confirmation
      ON audit_entries (silo, (metadata->>'appointmentId'), (metadata->>'memberId'), position)
      WHERE event_type = 'member.ownership_confirmed'`);
    await db.query(`CREATE INDEX IF NOT EXISTS audit_maintenance_reference
      ON audit_entries (silo, (metadata->>'maintenanceScopeId'),
        (metadata->>'maintenanceReference'), position DESC)
      WHERE event_type = 'memory.maintenance_recorded'`);
    await db.query('DROP INDEX IF EXISTS audit_maintenance_night');
    for (const key of ['request_id', 'permit_id', 'approval_id', 'conversation_id', 'requester_id', 'turn_id', 'decision']) {
      await db.query(`CREATE INDEX IF NOT EXISTS audit_${key} ON audit_entries (silo, ${key}, position DESC)`);
    }
    await db.query('CREATE INDEX IF NOT EXISTS audit_turn_evidence ON audit_entries (silo, conversation_id, turn_id, position)');
    await db.query('CREATE INDEX IF NOT EXISTS audit_anchors ON audit_entries (silo, anchor, position DESC)');
  },
  async drop(db) { await db.query('DROP TABLE IF EXISTS audit_entries'); },
  async apply(db, event, position) {
    if (!isAuditEventType(event.type)) return;
    const d = auditData(event);
    if (!d) return;
    if (event.type === 'delegation.started') {
      await saveDelegationStart(db, event, d, position);
      return;
    }
    const links = auditLinks(event, d);
    const { request, permit, approval } = links;
    const anchor = await selectedAnchor(db, event, d, request, permit, approval);
    const digest = z.string().regex(/^[a-f0-9]{64}$/u).safeParse(d['contextDigest']).data;
    const publicId = publicAuditId(event, d, anchor);
    const record = { ...metadata(event, d, position),
      ...await delegationMetadata(db, event, d),
      ...(publicId ? { eventId: publicId } : {}) };
    let requesterId = links.requesterId;
    if (event.type === 'takeover.refused' && record.actor?.kind === 'person') {
      requesterId = record.actor.id;
    }
    await db.query(`INSERT INTO audit_entries (silo,event_id,position,anchor,request_id,permit_id,
      approval_id,conversation_id,turn_id,requester_id,decision,context_digest,metadata,
      recorded_at,event_type,actor_id,outcome,public_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      ON CONFLICT (silo, event_id) DO NOTHING`, [event.silo, event.id, position, anchor, request, permit, approval,
      links.conversationId, links.turnId,
      requesterId,
      event.type === 'decision.recorded' ? d['outcome'] : null, digest, JSON.stringify(record),
      event.time, event.type, record.actor?.kind === 'unverified' ? null : record.actor?.id,
      record.status, publicId].map(value => value ?? null));
    if (anchor || event.type.startsWith('routine.') ||
      ['effect.observed', 'egress.observed', 'budget.settled',
      'security.alert_raised', 'gateway.observation_recorded',
      'tool.dispatch_started', 'tool.dispatch_recorded'].includes(event.type)) {
      await refreshOutcomes(db, event.silo, request, permit, event.id);
    }
  },
};

function selectedAnchor(db: Query, event: EventEnvelope, data: Record<string, unknown>,
  request: string | undefined, permit: string | undefined,
  approval: string | undefined): Promise<boolean> | boolean {
  if (event.type === 'memory.maintenance_recorded') {
    return maintenanceAnchor(db, event, data);
  }
  return isAnchor(event, request, permit, approval);
}

async function refreshOutcomes(db: Query, silo: string, request: string | undefined,
  permit: string | undefined, eventId: string): Promise<void> {
  const anchors = (await db.query<Entry>(`SELECT * FROM audit_entries WHERE silo = $1
    AND anchor = TRUE AND (event_id = $2 OR request_id = $3 OR permit_id = $4)`,
  [silo, eventId, request ?? null, permit ?? null])).rows;
  for (const anchor of anchors) {
    const signals = await readSignals(db, silo, anchor);
    const summary = explain(anchor, [], signals, false);
    await db.query('UPDATE audit_entries SET outcome = $3 WHERE silo = $1 AND event_id = $2',
      [silo, anchor.event_id, summary.outcome]);
  }
}

function isAnchor(event: EventEnvelope, request: string | undefined, permit: string | undefined,
  approval: string | undefined): boolean {
  if (event.type.startsWith('routine.')) return routineIsAnchor(event.type);
  // Decisions and alerts always start rows; correlated records attach to their action.
  // Uncorrelated effects stay evidence, while a gateway observation without a permit needs a row.
  if (event.type.startsWith('takeover.')) return true;
  if (event.type === 'conversation.child_result_published') return true;
  if (event.type === 'memory.maintenance_recorded') return true;
  if (event.type === 'security.alert_raised') {
    return true;
  }
  if (event.type === 'decision.recorded' || isDestinationRule(event)) {
    return true;
  }
  if (event.type === 'gateway.observation_recorded' && !permit) {
    return true;
  }
  if (request || permit || approval) {
    return false;
  }
  return !event.type.startsWith('effect.');
}

/** Read indexed anchors, then a fixed number of related records for each row. */
function checkedAuditLimit(value: number | undefined): number {
  const limit = value ?? 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('Invalid audit limit');
  return limit;
}

export async function readAudit(db: Query, silo: string,
  filter: AuditFilter & { conversationId?: string; requesterId?: string } = {}) {
  const where = ['silo = $1', 'anchor = TRUE'];
  const parameters: unknown[] = [silo];
  const equality = {
    conversation_id: filter.conversationId, requester_id: filter.requesterId,
    request_id: filter.requestId, turn_id: filter.turnId, decision: filter.decision,
    actor_id: filter.actorId, outcome: filter.outcome,
  };
  for (const [column, value] of Object.entries(equality)) {
    if (value === undefined) continue;
    parameters.push(value);
    where.push(`${column} = $${parameters.length}`);
  }
  if (filter.type) {
    where.push(prefixCondition(filter.type, parameters));
  }
  if (filter.family) {
    where.push(familyCondition(filter.family, parameters));
  }
  if (filter.from) {
    parameters.push(filter.from);
    where.push(`recorded_at >= $${parameters.length}`);
  }
  if (filter.to) {
    parameters.push(filter.to);
    where.push(`recorded_at <= $${parameters.length}`);
  }
  if (filter.reference) {
    parameters.push(filter.reference);
    const index = parameters.length;
    where.push(`((event_id = $${index} AND event_type NOT IN
        ('memory.maintenance_recorded', 'routine.due',
         'routine.occurrence_skipped', 'routine.occurrences_missed'))
      OR public_id = $${index} OR
      request_id = $${index} OR permit_id = $${index})`);
  }
  if (filter.before !== undefined) {
    parameters.push(filter.before);
    where.push(`position < $${parameters.length}`);
  }
  const limit = checkedAuditLimit(filter.limit);
  parameters.push(limit + 1);
  const sql = `SELECT * FROM audit_entries WHERE ${where.join(' AND ')}
    ORDER BY position DESC LIMIT $${parameters.length}`;
  const anchors = (await db.query<Entry>(sql, parameters)).rows;
  const page = anchors.slice(0, limit);
  const rows: AuditRow[] = [];
  for (const anchor of page) {
    const related = await readEvidence(db, silo, anchor, undefined, 21, false);
    const signals = await readSignals(db, silo, anchor);
    const row = explain(anchor, related.slice(0, 20), signals, related.length > 20);
    rows.push(row);
  }
  const nextBefore = anchors.length > limit ? Number(page.at(-1)!.position) : undefined;
  return auditResponseSchema.parse({ rows, ...(nextBefore ? { nextBefore } : {}) });
}

function evidenceCondition(alias: string): string {
  return `(${alias}.request_id = $3 OR ${alias}.permit_id = $4 OR
    (${alias}.conversation_id = $5 AND ${alias}.turn_id = $6 AND
      ${alias}.request_id IS NULL AND ${alias}.permit_id IS NULL AND
      (${alias}.requester_id IS NULL OR ${alias}.requester_id = $7)))`;
}

async function readEvidence(db: Query, silo: string, anchor: Entry,
  before: number | undefined, limit: number, includeAnchor: boolean): Promise<Entry[]> {
  if (anchor['event_type'] === 'conversation.child_result_published' ||
      anchor['event_type'] === 'delegation.completed' ||
      anchor['event_type'] === 'memory.maintenance_recorded' ||
      anchor['event_type'] === 'routine.occurrence_skipped' ||
      anchor['event_type'] === 'routine.occurrences_missed') {
    if (!includeAnchor || (before !== undefined && Number(anchor.position) >= before)) return [];
    return [anchor];
  }
  const direct = evidenceCondition('e');
  const matching = evidenceCondition('linked');
  const parameters: unknown[] = [silo, anchor.event_id, anchor.request_id,
    anchor.permit_id, anchor.conversation_id, anchor.turn_id, anchor.requester_id];
  const anchorCondition = includeAnchor ? 'e.event_id = $2 OR ' : '';
  const excludeAnchor = includeAnchor ? '' : 'AND e.event_id <> $2';
  const routineCondition = anchor['event_type'] === 'routine.due'
    ? "AND e.event_type LIKE 'routine.%'" : '';
  const beforeCondition = before === undefined ? '' : 'AND e.position < $8';
  if (before !== undefined) parameters.push(before);
  parameters.push(limit);
  const sql = `SELECT e.* FROM audit_entries e WHERE e.silo = $1 ${excludeAnchor}
    ${routineCondition}
    AND e.event_type NOT IN ('conversation.child_result_published',
      'delegation.started', 'delegation.completed')
    ${beforeCondition} AND (${anchorCondition}${direct} OR
      (e.event_type NOT IN ('tool.dispatch_started', 'tool.dispatch_recorded')
        AND e.approval_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM audit_entries linked WHERE linked.silo = $1
          AND linked.approval_id = e.approval_id AND ${matching})))
    ORDER BY e.position DESC LIMIT $${parameters.length}`;
  return (await db.query<Entry>(sql, parameters)).rows;
}

async function readSignals(db: Query, silo: string, anchor: Entry): Promise<Entry[]> {
  if (anchor['event_type'] === 'routine.due') {
    const result = await db.query<Entry>(`SELECT DISTINCT ON (event_type) * FROM audit_entries
      WHERE silo = $1 AND request_id = $2 AND event_type LIKE 'routine.%'
      ORDER BY event_type, position DESC`, [silo, anchor.request_id]);
    return result.rows;
  }
  if (anchor['event_type'] === 'conversation.child_result_published' ||
      anchor['event_type'] === 'memory.maintenance_recorded') return [];
  const types = ['effect.observed', 'egress.observed', 'security.alert_raised',
    'budget.settled', 'budget.reserved', 'gateway.observation_recorded',
    'tool.dispatch_started', 'tool.dispatch_recorded'];
  const parameters = [silo, anchor.event_id, anchor.request_id, anchor.permit_id,
    anchor.conversation_id, anchor.turn_id, anchor.requester_id, types];
  const direct = evidenceCondition('e');
  const sql = `SELECT DISTINCT ON (e.event_type) e.* FROM audit_entries e
    WHERE e.silo = $1 AND e.event_type = ANY($8::text[])
      AND (e.event_id = $2 OR ${direct})
    ORDER BY e.event_type, e.position DESC`;
  return (await db.query<Entry>(sql, parameters)).rows;
}

export async function readAuditDetail(db: Query, silo: string, auditId: string,
  filter: AuditDetailFilter = { limit: 20 }) {
  const anchor = (await db.query<Entry>(
    `SELECT * FROM audit_entries WHERE silo = $1 AND
      ((event_id = $2 AND event_type NOT IN ('memory.maintenance_recorded',
        'routine.due', 'routine.occurrence_skipped', 'routine.occurrences_missed'))
        OR public_id = $2)
      AND anchor = TRUE`,
    [silo, auditId])).rows[0];
  if (!anchor) return undefined;
  const page = await readEvidence(db, silo, anchor, filter.before, filter.limit + 1, true);
  const records = page.slice(0, filter.limit).map(entry => auditResponseSchema.shape.rows.element
    .shape.records.element.parse(entry.metadata));
  const nextBefore = page.length > filter.limit ? Number(page[filter.limit - 1]!.position) : undefined;
  return auditDetailSchema.parse({ id: anchor['public_id'] ?? anchor.event_id, records,
    ...(nextBefore ? { nextBefore } : {}) });
}

/**
 * Build the history summary from all available signals so paginating the supporting records
 * cannot change the reported outcome.
 */
function explain(anchor: Entry, entries: Entry[], signals: Entry[],
  hasMoreEvidence: boolean): AuditRow {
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
