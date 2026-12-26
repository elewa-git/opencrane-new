/** @file Select events for the audit history and filter saved entries by event family. */
import { egressDestinationAllowed, egressDestinationRevoked } from '@opencrane/events-egress';
import { FileEventType } from '@opencrane/events-files/names';
import { egressDomainsEvent } from '@opencrane/events-egress/domains';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { AuditFilter } from '@opencrane/protocol-record-history/types';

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
  FileEventType.Changed,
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
/** Select only the event types whose safe fields belong in the audit history. */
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

const familyPrefixes = {
  members: ['member', 'ownership', 'team', 'assistant', 'grant', 'silo'],
  tools: ['tool', 'mcp', 'connection', 'egress', 'credential', 'provider', 'model'],
  spending: ['budget', 'effect', 'decision', 'gateway'],
  memory: ['memory'],
  routines: ['routine'],
} as const;

/** Add the bounds for one event prefix to a parameterised audit query. */
export function prefixCondition(prefix: string, parameters: unknown[]): string {
  parameters.push(`${prefix}.`);
  const start = parameters.length;
  parameters.push(`${prefix}/`);
  return `(event_type COLLATE "C" >= $${start}
    AND event_type COLLATE "C" < $${parameters.length})`;
}

/** Match any of the event prefixes in the family selected by the viewer. */
export function familyCondition(family: NonNullable<AuditFilter['family']>,
  parameters: unknown[]): string {
  const conditions: string[] = [];
  for (const prefix of familyPrefixes[family]) {
    conditions.push(prefixCondition(prefix, parameters));
  }
  return `(${conditions.join(' OR ')})`;
}

/** Apply the default page size and reject out-of-range limits before querying the audit table. */
export function checkedAuditLimit(value: number | undefined): number
{
  const defaultLimit = 20;
  const maximumLimit = 50;
  const limit = value ?? defaultLimit;
  if (!Number.isInteger(limit) || limit < 1 || limit > maximumLimit)
    throw new Error('Invalid audit limit');
  return limit;
}

/** Match related records by request, permit or an otherwise unlinked turn. */
export function evidenceCondition(alias: string): string
{
  return `(${alias}.request_id = $3 OR ${alias}.permit_id = $4 OR
    (${alias}.conversation_id = $5 AND ${alias}.turn_id = $6 AND
      ${alias}.request_id IS NULL AND ${alias}.permit_id IS NULL AND
      (${alias}.requester_id IS NULL OR ${alias}.requester_id = $7)))`;
}

/** Keep changes to allowed destinations separate from reports made by the relay. */
export function isDestinationRule(event: EventEnvelope)
{
  return event.type === egressDestinationAllowed ||
    event.type === egressDestinationRevoked ||
    event.type === egressDomainsEvent.type;
}
