/** @file End outstanding memberships and grants when Ops processes a member’s departure. */

import { TeamMembershipEvent } from '@opencrane/events-people-membership';
import type { memberAuthorisation } from '@opencrane/authz/members';
import { assistantSettingsChangedDataSchema } from '@opencrane/events-agents';
import {
  departureCleanupCompletedSchema,
} from '@opencrane/events-people-membership/records';
import { grantRevokedDataSchema } from '@opencrane/events-grants';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { registerHandler } from '@opencrane/handlers/registration';
import type { Query } from '@opencrane/projections/db';
import { field } from '@opencrane/computers-lifecycle';
import { suspendPersonalComputers } from '@opencrane/computers-lifecycle/departure';
import {
  actor, type Change, readHistory, savedDeparture, cleanupInputs, personalAssistants,
  grantChanges, appendChanges, cleanupId,
} from '@opencrane/people/departure';

/** Remove only a membership that was still active when the group was read. */
function groupChanges(rows: StoredEvent[], memberId: string): Change[] {
  let membership: EventEnvelope | undefined;
  for (const { event } of rows) {
    if (event.type.startsWith('team.member_') && field(event.data, 'memberId') === memberId) {
      membership = event;
    }
  }
  if (membership?.type !== TeamMembershipEvent.Added) {
    return [];
  }
  const teamId = field(membership.data, 'teamId');
  const data = { teamId, memberId, removedBy: actor };
  return [{ type: TeamMembershipEvent.Removed, resource: teamId, data }];
}

/** Deactivate each personal assistant once and leave shared assistants alone. */
function assistantChanges(rows: StoredEvent[], assistants: Set<string>): Change[] {
  let assistantId: string | undefined;
  let active = true;
  for (const { event } of rows) {
    if (event.type === 'assistant.created') assistantId = field(event.data, 'assistantId');
    if (event.type === 'assistant.settings_changed') {
      const settings = assistantSettingsChangedDataSchema.parse(event.data);
      if (settings.active !== undefined) active = settings.active;
    }
  }
  if (!assistantId || !assistants.has(assistantId) || !active) return [];
  const data = { assistantId, active: false, changedFields: ['active'], changedBy: actor };
  return [{ type: 'assistant.settings_changed', resource: assistantId, data }];
}

/** Collect the changes for one stream in the order used by earlier attempts. */
function changesFor(rows: StoredEvent[], memberId: string, assistants: Set<string>) {
  return [...groupChanges(rows, memberId), ...assistantChanges(rows, assistants),
    ...grantChanges(rows, memberId, assistants)];
}

/** Register cleanup so an incomplete departure can resume after a retry. */
export function departureCleanupHandler(store: EventStore,
  authorisation: Pick<ReturnType<typeof memberAuthorisation>, 'applied'>, now = Date.now) {
  /** Wait for personal computers and permission receipts before recording completion. */
  async function cleanup(trigger: EventEnvelope, db: Query) {
    const deadline = performance.now() + 10_000;
    const departure = await savedDeparture(store, trigger, deadline);
    if (!departure) return;
    const auditSubject = `memberaudit-${departure.memberId}`;
    const audit = await readHistory(store, auditSubject, trigger.silo, deadline);
    const completionType = 'member.departure_cleanup_completed';
    const completionId = cleanupId(trigger, completionType, auditSubject, departure.memberId);
    /** Recognise the completion for this removal alone. */
    function completed(row: StoredEvent) {
      return row.event.id === completionId;
    }
    if (audit.some(completed)) {
      return;
    }
    const histories = await cleanupInputs(store, db, trigger, departure.memberId, deadline);
    const assistants = personalAssistants(histories, departure.memberId);
    for (const [subject, rows] of histories) {
      const changes = changesFor(rows, departure.memberId, assistants);
      await appendChanges(store, trigger, departure.position, subject, rows, changes, deadline, now);
    }
    const computer = await suspendPersonalComputers(store, trigger, departure.position,
      assistants, deadline, now);
    const sections = await confirmedResults(histories, trigger, authorisation);
    sections.computer = computer;
    const completion = { memberId: departure.memberId, removalId: trigger.id, sections };
    const data = departureCleanupCompletedSchema.parse(completion);
    const change = { type: completionType, resource: departure.memberId, data };
    await appendChanges(store, trigger, departure.position, auditSubject, audit,
      [change], deadline, now);
  }
  return registerHandler('cleanup-departure', cleanup);
}

/** Identify the completion section and resource for a saved change. */
function resultReference(event: EventEnvelope) {
  if (event.type === TeamMembershipEvent.Removed) {
    return { section: 'groups' as const, resource: field(event.data, 'teamId') };
  }
  if (event.type === 'assistant.settings_changed') {
    return { section: 'assistant' as const, resource: field(event.data, 'assistantId') };
  }
  if (event.type === 'grant.revoked') {
    const grant = grantRevokedDataSchema.parse(event.data);
    const resource = JSON.stringify([grant.resourceType, grant.resourceId,
      grant.granteeKind, grant.granteeId]);
    return { section: 'grants' as const, resource };
  }
  return undefined;
}

/** Wait only for permission changes that affect this member or their personal assistants. */
function requiresPermissionReceipt(event: EventEnvelope, memberId: string, assistants: Set<string>) {
  if (event.type === TeamMembershipEvent.Removed) {
    return field(event.data, 'memberId') === memberId;
  }
  if (event.type !== 'grant.revoked') {
    return false;
  }
  const grant = grantRevokedDataSchema.parse(event.data);
  const kinds = grant.granteeKind ? [grant.granteeKind] : ['member', 'assistant'];
  const personal = kinds.includes('assistant') && assistants.has(grant.granteeId);
  const direct = kinds.includes('member') && grant.granteeId === memberId;
  return personal || direct;
}

/** Require permission receipts and recover saved results from earlier attempts. */
async function confirmedResults(histories: Map<string, StoredEvent[]>, trigger: EventEnvelope,
  authorisation: Pick<ReturnType<typeof memberAuthorisation>, 'applied'>) {
  const memberId = field(trigger.data, 'memberId');
  const assistants = personalAssistants(histories, memberId);
  const sections = { groups: [] as string[], grants: [] as string[],
    assistant: [] as string[], computer: [] as string[] };
  // Include earlier attempts because a saved change can outlive a lost reply.
  for (const [subject, rows] of histories) {
    for (const { event } of rows) {
      if (requiresPermissionReceipt(event, memberId, assistants) && !await authorisation.applied(event.id)) {
        throw new Error('Departure permissions pending');
      }
      const result = resultReference(event);
      if (!result || event.id !== cleanupId(trigger, event.type, subject, result.resource)) {
        continue;
      }
      sections[result.section].push(event.id);
    }
  }
  return sections;
}
