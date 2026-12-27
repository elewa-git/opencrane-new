/** @file Read the organisation overview and check current access before sending results. */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import { isToolPolicyAvailable } from '@opencrane/projections-tools-policy';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people-access/member-authority';
import type { Query } from '@opencrane/projections/db';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { buildOverview, invalidOverviewCursor } from '@opencrane/admin-overview';
import type { OverviewRow, OverviewSource } from '@opencrane/admin-overview/types';
import {
  OverviewAction,
  OverviewPriority,
  OverviewSourceName as OverviewName,
  OverviewSourceStatus,
} from '@opencrane/protocol-organisation-overview/values';
import type { IntegrationOptions } from '../integrations/routes.ts';
import type {
  AuditRecord, AvailableName, IntegrationRecord, MemberRecord, ProviderRecord,
  ReadOptions, RoutineRecord, SavedProvider, SpendingRecord,
} from './routes.types.ts';

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().min(1).max(1000).optional(),
}).strict();

const checkpointNames: Record<AvailableName, string> = {
  [OverviewName.People]: 'members',
  [OverviewName.Providers]: 'providers',
  [OverviewName.Integrations]: 'mcp catalogue',
  [OverviewName.Spending]: 'model-budgets',
  [OverviewName.Memory]: 'audit',
  [OverviewName.Routines]: 'audit',
};

/** Keep the source id for sorting and use the public id in the link. */
function overviewRow(source: OverviewName, id: string, sourceId: string,
  priority: OverviewPriority, eventAt: string | null, revision: number,
  action: OverviewRow['action'], href: string): OverviewRow
{
  return { source, id, sourceId, priority, eventAt, revision, action, href };
}

/** Offer the invitation page only for a person who still needs to join. */
function peopleRow(record: MemberRecord): OverviewRow | null
{
  if (record.status !== 'invited') {
    return null;
  }
  return overviewRow(OverviewName.People, record.member_id, `member:${record.member_id}`,
    OverviewPriority.NeedsInput, null, 0, OverviewAction.ViewInvitationLinks, '/org/people');
}

/** Use the most recent check to date the provider task. */
function latestProviderFact(provider: SavedProvider)
{
  let latest = provider.reachable;
  if (provider.modelAnswer && (!latest || provider.modelAnswer.time >= latest.time)) {
    latest = provider.modelAnswer;
  }
  return latest;
}

/** Recognise a provider check whose outcome could not be confirmed. */
function isUnknownProviderOutcome(outcome: string): boolean
{
  return outcome === 'unknown' || outcome === 'outcome_unknown';
}

/** Keep a budget refusal visible alongside failed provider checks. */
function isFailedProviderOutcome(outcome: string): boolean
{
  return outcome === 'fail' || outcome === 'budget_refused';
}

/** Ignore old settings when deciding which provider issue to show. */
function currentProviderIssue(fact: SavedProvider['reachable'],
  revision: number): typeof OverviewPriority.Unknown | typeof OverviewPriority.Failure | null
{
  if (!fact || fact.revision !== revision) {
    return null;
  }
  if (isUnknownProviderOutcome(fact.outcome)) {
    return OverviewPriority.Unknown;
  }
  if (isFailedProviderOutcome(fact.outcome)) {
    return OverviewPriority.Failure;
  }
  return null;
}

/** Require both checks to pass for the current provider settings. */
function providerPriority(provider: SavedProvider): OverviewPriority
{
  const reachable = provider.reachable;
  const modelAnswer = provider.modelAnswer;
  const reachabilityIssue = currentProviderIssue(reachable, provider.revision);
  const modelIssue = currentProviderIssue(modelAnswer, provider.revision);
  if (reachabilityIssue === OverviewPriority.Unknown ||
      modelIssue === OverviewPriority.Unknown) {
    return OverviewPriority.Unknown;
  }
  if (reachabilityIssue === OverviewPriority.Failure ||
      modelIssue === OverviewPriority.Failure) {
    return OverviewPriority.Failure;
  }
  // Require both checks for the current configuration, even if one passed later.
  if (!reachable || !modelAnswer) {
    return OverviewPriority.NeedsInput;
  }
  if (reachable.revision !== provider.revision ||
      modelAnswer.revision !== provider.revision) {
    return OverviewPriority.NeedsInput;
  }
  if (reachable.outcome === 'pass' && modelAnswer.outcome === 'pass') {
    return OverviewPriority.Ready;
  }
  return OverviewPriority.NeedsInput;
}

/** Link to the provider and show its most urgent outstanding check. */
export function providerRow(record: ProviderRecord): OverviewRow
{
  const provider = record.state;
  const latest = latestProviderFact(provider);
  const priority = providerPriority(provider);
  return overviewRow(OverviewName.Providers, provider.providerId,
    latest?.changeId ?? `provider:${provider.providerId}`, priority,
    latest?.time ?? null, provider.revision, OverviewAction.ViewEvidence,
    `/org/providers/${encodeURIComponent(provider.providerId)}`);
}

/** Use the checked tool policy to decide whether a review is due. */
function integrationRow(record: IntegrationRecord): OverviewRow
{
  const parsed = toolPolicySchema.safeParse(record.policy);
  let priority: OverviewPriority = OverviewPriority.NeedsInput;
  let eventAt = record.changed_at;
  let revision = Number(record.position);
  if (record.lifecycle === 'rejected' || parsed.success && parsed.data.rejected === true) {
    priority = OverviewPriority.Failure;
  } else if (parsed.success && isToolPolicyAvailable(parsed.data)) {
    priority = OverviewPriority.Ready;
    eventAt = parsed.data.checkedAt ?? record.changed_at;
    revision = parsed.data.policyRevision;
  }
  return overviewRow(OverviewName.Integrations, record.server_id, `mcp:${record.server_id}`,
    priority, eventAt, revision, OverviewAction.ReviewTools,
    `/org/integrations/${encodeURIComponent(record.server_id)}`);
}

/** Link to an unresolved charge until the reservation settles or is released. */
function spendingRow(record: SpendingRecord): OverviewRow | null
{
  if (record.data.state === 'settled' || record.data.state === 'released') {
    return null;
  }
  return overviewRow(OverviewName.Spending, record.permit_id, `effect:${record.permit_id}`,
    OverviewPriority.Unknown, record.data.reservedAt, Number(record.position), OverviewAction.ViewEvidence,
    `/api/org/effects/${encodeURIComponent(record.permit_id)}`);
}

/** Show a maintenance task only when its public reference matches the audit row. */
export function memoryRow(record: AuditRecord): OverviewRow | null
{
  const metadata = z.object({ maintenanceReference: z.string().regex(/^[a-f0-9]{32}$/u),
    maintenanceAction: z.enum([
    'due', 'prepared', 'refused', 'missed', 'no_changes',
  ]) }).safeParse(record.metadata);
  if (!metadata.success || record.public_id !== metadata.data.maintenanceReference ||
      metadata.data.maintenanceAction === 'no_changes') {
    return null;
  }
  const action = metadata.data.maintenanceAction;
  let priority: OverviewPriority = OverviewPriority.Unknown;
  if (action === 'refused' || action === 'missed') {
    priority = OverviewPriority.Failure;
  }
  const eventAt = record.recorded_at instanceof Date
    ? record.recorded_at.toISOString() : record.recorded_at;
  return overviewRow(OverviewName.Memory, record.public_id, `memory:${record.public_id}`,
    priority, eventAt, Number(record.position), OverviewAction.ViewEvidence,
    `/api/org/history/${encodeURIComponent(record.public_id)}`);
}

/** Show a dated success only if the recorded run has a valid finish time. */
export function routineRow(record: RoutineRecord): OverviewRow | null
{
  const reference = z.string().regex(/^[a-f0-9]{32}$/u).safeParse(record.public_id);
  const metadata = z.object({ routineState: z.enum([
    'due', 'skipped', 'missed', 'admitted', 'prepared', 'send_uncertain',
    'stop_requested', 'finished',
  ]) }).safeParse(record.metadata);
  if (!reference.success || !metadata.success) {
    throw new Error('Routine history unavailable');
  }
  let priority: OverviewPriority = OverviewPriority.Unknown;
  let eventAt = record.latest_at ?? record.recorded_at;
  if (record.outcome === 'not_dispatched' || record.outcome === 'error') {
    priority = OverviewPriority.Failure;
  }
  if (record.outcome === 'success' && record.finished_at) {
    const finished = record.finished_at instanceof Date
      ? record.finished_at.toISOString() : record.finished_at;
    if (z.iso.datetime({ offset: true }).safeParse(finished).success) {
      priority = OverviewPriority.Ready;
      eventAt = finished;
    }
  }
  const date = eventAt instanceof Date ? eventAt.toISOString() : eventAt;
  return overviewRow(OverviewName.Routines, reference.data, `routine:${reference.data}`,
    priority, date, Number(record.position), OverviewAction.ViewEvidence,
    `/api/org/history/${reference.data}`);
}

/** Check one projection against the log and mark missing or incomplete rows unavailable. */
export async function loadSource<T extends Record<string, Date | z.core.util.JSONType>>(
  name: AvailableName, db: Query,
  silo: string, head: number, deadline: number, sql: string,
  convert: (record: T) => OverviewRow | null): Promise<OverviewSource>
{
  const checkedAt = new Date().toISOString();
  let checkpoint: number | null = null;
  try {
    const progress = await db.query<{ sequence: string }>(
      'SELECT sequence FROM projection_checkpoints WHERE name = $1',
      [checkpointNames[name]], { deadline });
    checkpoint = progress.rows[0] ? Number(progress.rows[0].sequence) : null;
    if (checkpoint === null) {
      return { name, status: OverviewSourceStatus.Unavailable, checkpoint, checkedAt, rows: [] };
    }
    const result = await db.query<T>(sql, [silo], { deadline });
    const rows: OverviewRow[] = [];
    for (const record of result.rows.slice(0, 50)) {
      const row = convert(record);
      if (row) {
        rows.push(row);
      }
    }
    let status: OverviewSource['status'] = OverviewSourceStatus.Current;
    if (checkpoint < head) {
      status = OverviewSourceStatus.Applying;
    }
    if (result.rows.length > 50) {
      status = OverviewSourceStatus.Unavailable;
    }
    return { name, status, checkpoint, checkedAt, rows };
  } catch {
    return { name, status: OverviewSourceStatus.Unavailable, checkpoint, checkedAt, rows: [] };
  }
}

/** Load bounded results under one deadline and report unavailable sources. */
async function loadOverview(options: ReadOptions, deadline: number): Promise<OverviewSource[]>
{
  const head = await options.store.head(undefined, deadline);
  const silo = options.silo;
  const people = loadSource(OverviewName.People, options.db, silo, head, deadline,
    'SELECT member_id, status FROM members WHERE silo = $1 ORDER BY member_id LIMIT 51',
    peopleRow);
  const providers = loadSource(OverviewName.Providers, options.db, silo, head, deadline,
    'SELECT state FROM providers WHERE silo = $1 ORDER BY provider_id LIMIT 51',
    providerRow);
  const integrations = loadSource(OverviewName.Integrations, options.db, silo, head, deadline,
    `SELECT server_id, lifecycle, changed_at, position, policy FROM mcp_catalogue
      WHERE silo = $1 ORDER BY server_id LIMIT 51`, integrationRow);
  const memory = loadSource(OverviewName.Memory, options.db, silo, head, deadline,
    `SELECT public_id, position, recorded_at, metadata FROM audit_entries
      WHERE silo = $1 AND event_type = 'memory.maintenance_recorded' AND anchor = TRUE
      ORDER BY position DESC LIMIT 51`, memoryRow);
  const routines = loadSource(OverviewName.Routines, options.db, silo, head, deadline,
    `SELECT anchor.public_id, anchor.position, anchor.recorded_at, anchor.outcome,
      anchor.metadata, latest.recorded_at AS latest_at, finished.recorded_at AS finished_at
      FROM audit_entries anchor
      LEFT JOIN LATERAL (
        SELECT recorded_at FROM audit_entries evidence
        WHERE evidence.silo = anchor.silo AND evidence.request_id = anchor.request_id
          AND evidence.event_type LIKE 'routine.%'
        ORDER BY evidence.position DESC LIMIT 1
      ) latest ON TRUE
      LEFT JOIN LATERAL (
        SELECT recorded_at FROM audit_entries evidence
        WHERE evidence.silo = anchor.silo AND evidence.request_id = anchor.request_id
          AND evidence.event_type = 'routine.run_finished'
        ORDER BY evidence.position DESC LIMIT 1
      ) finished ON TRUE
      WHERE anchor.silo = $1 AND anchor.anchor = TRUE
        AND anchor.event_type IN ('routine.due', 'routine.occurrence_skipped',
          'routine.occurrences_missed')
      ORDER BY anchor.position DESC LIMIT 51`, routineRow);
  let spending: Promise<OverviewSource>;
  if (options.modelDb) {
    spending = loadSource(OverviewName.Spending, options.modelDb, silo, head, deadline,
      `SELECT permit_id, position, data FROM model_current_effects
        WHERE silo = $1 ORDER BY permit_id LIMIT 51`,
      spendingRow);
  } else {
    spending = Promise.resolve({ name: OverviewName.Spending,
      status: OverviewSourceStatus.Unavailable, checkpoint: null,
      checkedAt: new Date().toISOString(), rows: [] });
  }
  const loaded = await Promise.all([people, providers, integrations, spending, memory, routines]);
  const checkedAt = new Date().toISOString();
  for (const name of [OverviewName.Publication] as const) {
    loaded.push({ name, status: OverviewSourceStatus.Unavailable, checkpoint: null, checkedAt, rows: [] });
  }
  return loaded;
}

/** Register the organisation overview for signed-in owners and admins. */
export function registerOverviewRoutes(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions, integrations?: IntegrationOptions, historyAvailable = false)
{
  app.get('/api/org/overview', handle);

  /** Check current access after loading and before sending any saved results. */
  async function handle(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return reply.code(401).send({ status: 'refused' });
    }
    if (!options || !config.expectedOrgId) {
      return reply.code(503).send({ status: 'unavailable' });
    }
    if (!trustedRead(config, options, integrations, session)) {
      return reply.code(403).send({ status: 'refused' });
    }
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ status: 'refused' });
    }
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        throw new MemberAccessRefused();
      }
      const ready = { ...options, modelDb: integrations?.modelDb };
      const deadline = performance.now() + 2000;
      const loading = loadOverview(ready, deadline);
      const loaded = (await Promise.allSettled([loading]))[0];
      // Check current access once after loading, even when a source read fails.
      const role = await readActiveMember(options.store, options.binding, memberId, 'admin');
      if (loaded.status !== 'fulfilled') {
        return reply.code(503).send({ status: 'unavailable' });
      }
      const overview = buildOverview(loaded.value, parsed.data.limit, parsed.data.cursor);
      const capabilities = {
        people: { read: true, manage: true },
        ownership: { manage: role === 'owner' },
        providers: { read: true, manage: true },
        integrations: { read: Boolean(integrations), manage: Boolean(integrations) },
        spending: { read: Boolean(integrations?.modelDb), manage: Boolean(integrations?.modelDb) },
        routines: { readOwn: true },
        changeHistory: { read: historyAvailable },
      };
      return reply.send({ ...overview, viewer: { role }, capabilities });
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        return reply.code(403).send({ status: 'refused' });
      }
      if (error instanceof Error && error.message === invalidOverviewCursor) {
        return reply.code(400).send({ status: 'refused' });
      }
      return reply.code(503).send({ status: 'unavailable' });
    }
  }
}

/** Verify the session and configured readers belong to this organisation. */
function trustedRead(config: AuthConfig, options: GroupOptions,
  integrations: IntegrationOptions | undefined, session: { sub: string; orgId: string })
{
  return isOrganisationSession(config, session) && options.silo === options.binding.silo &&
    (!integrations || integrations.silo === options.silo);
}
