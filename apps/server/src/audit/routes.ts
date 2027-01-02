/** @file Show admins the organisation's history and members the history of their own chats. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { auditFilterSchema, auditDetailFilterSchema } from '@opencrane/protocol-record-history';
import type { AuditDetailFilter, AuditRow, AuditRecord } from '@opencrane/protocol-record-history/types';
import { readAudit, readAuditDetail } from '@opencrane/projections-audit-history';
import type { Query } from '@opencrane/projections/db';
import type { connectMemberFeed } from '@opencrane/projections-database/postgres';
import { currentMembership } from '@opencrane/people-ownership/state';
import { readAccountingProgress } from '@opencrane/budgets-accounting/progress';
import { readMembershipProgress } from '@opencrane/people-inventory/membership-progress';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { chatAccess } from '@opencrane/conversations-participation/access';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';

/** Supply the saved history and the services that check who may read it. */
export interface AuditOptions {
  /** Read history only for this customer installation. */
  silo: string;
  /** Check current membership and chat access against the event log. */
  store: EventStore;
  /** Read history entries from the projection tables. */
  db: Query;
  /** Check permissions here. Requests are refused if its silo differs. */
  binding: Binding;
  /** Find the member who belongs to the signed-in identity. */
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
}
/** Serve history only after checking access again once the entries have loaded. */
export function registerAuditRoutes(app: FastifyInstance, config: AuthConfig, options?: AuditOptions) {
  // Require this organisation even when development sign-in allows named outsiders.
  const organisationConfig = { ...config, extraIdentities: [] };
  for (const url of ['/api/org/history', '/api/conversations/:conversationId/history']) app.get(url, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) return reply.code(401).send({ status: 'refused' });
    if (!options) return reply.code(503).send({ status: 'unavailable' });
    if (!isOrganisationSession(organisationConfig, session)
      || options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused' });
    }
    try {
      const filters = conversationIdFromPath(request.params)
        ? auditFilterSchema.pick({ before: true, requestId: true, turnId: true,
          decision: true }).strict().parse(request.query)
        : auditFilterSchema.parse(request.query);
      const { conversationId } = z.object({ conversationId: recordIdSchema.optional() }).parse(request.params);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) return reply.code(403).send({ status: 'refused' });
      const query = { ...filters,
        ...(conversationId ? { conversationId, requesterId: memberId, limit: 50 } : {}) };
      const loading = readAudit(options.db, options.silo, query);
      const [loaded] = await Promise.allSettled([loading]);
      // Check access after failed loads too, so errors cannot reveal protected history.
      const allowed = await access(options, memberId, conversationId);
      if (!allowed) return reply.code(403).send({ status: 'refused' });
      if (loaded.status === 'rejected') throw loaded.reason;
      if (conversationId) {
        const checkedRows = await visibleRows(options, memberId, loaded.value.rows);
        const rows = checkedRows.map(conversationRow);
        return reply.send({ ...loaded.value, rows });
      }
      const rows = await visibleRows(options, memberId, loaded.value.rows);
      return reply.send({ ...loaded.value, rows });
    } catch (error) {
      if (error instanceof z.ZodError) return reply.code(400).send({ status: 'invalid_request' });
      request.log.error({ operation: 'audit.read' }, 'Audit history unavailable');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
  app.get('/api/org/history/:auditId', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) return reply.code(401).send({ status: 'refused' });
    if (!options) return reply.code(503).send({ status: 'unavailable' });
    if (!isOrganisationSession(organisationConfig, session)
      || options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused' });
    }
    try {
      const { auditId } = z.object({ auditId: z.string().regex(/^[\w:.-]{1,300}$/u) })
        .parse(request.params);
      const filter = auditDetailFilterSchema.parse(request.query);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) return reply.code(403).send({ status: 'refused' });
      const loading = loadDetail(options, auditId, filter);
      const [loaded] = await Promise.allSettled([loading]);
      // Check access after failed loads too, so errors cannot reveal a protected record.
      const allowed = await access(options, memberId);
      if (!allowed) return reply.code(403).send({ status: 'refused' });
      if (loaded.status === 'rejected') throw loaded.reason;
      const result = loaded.value;
      if (!result) return reply.code(404).send({ status: 'not_found' });
      const rights = new Map<string, boolean>();
      const records: AuditRecord[] = [];
      for (const record of result.records) {
        records.push(await visibleRecord(options, memberId, record, rights));
      }
      return reply.send({ ...result, records });
    } catch (error) {
      if (error instanceof z.ZodError) return reply.code(400).send({ status: 'invalid_request' });
      request.log.error({ operation: 'audit.detail' }, 'Audit detail unavailable');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}
function conversationRow(row: AuditRow): AuditRow {
  const result = { ...row };
  delete result.reservedCents;
  delete result.settledCents;
  result.records = [];
  // Keep money choices and resolver details in the organisation's admin history.
  for (const record of row.records) {
    if (record.type === 'effect.resolved') {
      continue;
    }
    const visible = { ...record };
    delete visible.currentAccounting;
    delete visible.amountCents;
    delete visible.savedOutcome;
    result.records.push(visible);
  }
  return result;
}
async function visibleRows(options: AuditOptions, memberId: string,
  rows: AuditRow[]): Promise<AuditRow[]> {
  const rights = new Map<string, boolean>();
  const visible: AuditRow[] = [];
  for (const row of rows) {
    const records: AuditRecord[] = [];
    for (const record of row.records) {
      records.push(await visibleRecord(options, memberId, record, rights));
    }
    const publication = row.records.find(isChildPublication);
    if (!publication) {
      visible.push({ ...row, records });
      continue;
    }
    const parentAllowed = publication.parentConversationId
      ? rights.get(publication.parentConversationId) : false;
    const childAllowed = publication.childConversationId
      ? rights.get(publication.childConversationId) : false;
    visible.push({ ...row, records,
      conversationId: parentAllowed ? row.conversationId : undefined,
      turnId: childAllowed ? row.turnId : undefined });
  }
  return visible;
}
function isChildPublication(record: AuditRecord): boolean {
  return record.type === 'conversation.child_result_published';
}
async function visibleRecord(options: AuditOptions, memberId: string,
  record: AuditRecord, rights: Map<string, boolean>): Promise<AuditRecord> {
  if (record.type === 'memory.maintenance_recorded') {
    return visibleMaintenance(record, memberId);
  }
  if (record.type === 'delegation.completed') {
    return visibleDelegation(options, memberId, record, rights);
  }
  return visiblePublication(options, memberId, record, rights);
}

function visibleMaintenance(record: AuditRecord, memberId: string): AuditRecord {
  const visible: AuditRecord = { ...record };
  const scopeId = record.maintenanceScopeId;
  if (record.maintenanceMemberId === memberId && scopeId) {
    // The memory route checks the owner's rights again when the link opens.
    visible.taskHref = `/api/memory/${scopeId}/maintenance`;
    return visible;
  }
  delete visible.maintenanceScopeId;
  delete visible.maintenanceMemberId;
  delete visible.maintenanceRootId;
  delete visible.taskHref;
  return visible;
}
async function visibleDelegation(options: AuditOptions, memberId: string,
  record: AuditRecord, rights: Map<string, boolean>): Promise<AuditRecord> {
  const childId = record.childConversationId;
  const childAllowed = childId
    ? await conversationRight(options, memberId, childId, rights) : false;
  if (!childAllowed) {
    // Show one entry without disclosing the child, its result or hidden descendants.
    return { eventId: record.eventId, type: record.type, position: record.position,
      source: record.source, status: 'recorded', recordedAt: record.recordedAt,
      delegationAccess: 'restricted', joinStatus: record.joinStatus };
  }
  const visible: AuditRecord = { ...record, delegationAccess: 'visible',
    taskHref: `/workspace?conversation=${childId}` };
  const parentId = record.parentConversationId;
  const parentAllowed = parentId
    ? await conversationRight(options, memberId, parentId, rights) : false;
  if (!parentAllowed) {
    delete visible.parentConversationId;
    delete visible.parentDelegationId;
    delete visible.rootId;
  }
  return visible;
}
async function visiblePublication(options: AuditOptions, memberId: string,
  record: AuditRecord, rights: Map<string, boolean>): Promise<AuditRecord> {
  if (!isChildPublication(record)) return record;
  const visible: AuditRecord = { ...record };
  delete visible.parentConversationId;
  delete visible.childConversationId;
  delete visible.resultEventId;
  delete visible.taskHref;
  const parentId = record.parentConversationId;
  const childId = record.childConversationId;
  const parentAllowed = parentId
    ? await conversationRight(options, memberId, parentId, rights) : false;
  const childAllowed = childId
    ? await conversationRight(options, memberId, childId, rights) : false;
  if (parentId && parentAllowed) {
    visible.parentConversationId = parentId;
    visible.taskHref = `/workspace?conversation=${parentId}`;
  }
  if (childId && childAllowed) {
    visible.childConversationId = childId;
    visible.resultEventId = record.resultEventId;
  }
  if (!parentAllowed && !childAllowed) {
    delete visible.publicationKind;
    delete visible.actor;
  }
  return visible;
}

/** Reuse this member’s audit access decision without treating a service failure as a refusal. */
async function conversationRight(options: AuditOptions, memberId: string,
  conversationId: string, rights: Map<string, boolean>): Promise<boolean>
{
  const previous = rights.get(conversationId);
  if (previous !== undefined)
    return previous;
  try {
    await chatAccess(options, { memberId, conversationId });
    rights.set(conversationId, true);
    return true;
  } catch (error) {
    if (!(error instanceof Error) || !isChatRefused(error))
      throw error;
    rights.set(conversationId, false);
    return false;
  }
}
async function loadDetail(options: AuditOptions, auditId: string, filter: AuditDetailFilter) {
  const result = await readAuditDetail(options.db, options.silo, auditId, filter);
  if (result) {
    await readMembershipProgress(options.db, options.binding, result.records);
    await readAccountingProgress(options.db, options.silo, result.records);
  }
  return result;
}
function conversationIdFromPath(params: unknown): boolean {
  return typeof params === 'object' && params !== null && 'conversationId' in params;
}
async function access(options: AuditOptions, memberId: string, conversationId?: string) {
  const auth = memberAuthorisation(options.binding);
  const membership = await currentMembership(options.store, options.silo, memberId);
  if (!membership.role || (!conversationId && !['owner', 'admin'].includes(membership.role))) {
    return false;
  }
  for (const row of membership.facts) {
    if (!await auth.applied(row.event.id)) {
      throw new Error('IAM behind');
    }
  }
  const permission = conversationId ? await auth.conversation(memberId, conversationId, 'read') :
    await auth.check(memberId, 'admin');
  if (permission.status === 'unavailable') throw new Error('IAM unavailable');
  return permission.allowed;
}
