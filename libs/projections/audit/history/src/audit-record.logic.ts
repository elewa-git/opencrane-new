/**
 * @file Choose what an administrator may see about one event.
 *
 * The audit projection saves only the result, so private commands, arguments and contents never
 * reach the history table. These rules do not read the database.
 */
import { z } from 'zod';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { effectResolvedDataSchema, EffectEventType } from '@opencrane/events-effects';
import { DelegationEventType } from '@opencrane/events-computers/delegation';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { MemberRole, memberRoleSchema, teamCreated } from '@opencrane/events-people-membership';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { auditReasons, withheldAuditText } from '@opencrane/protocol-record-history';
import type { AuditRecord } from '@opencrane/protocol-record-history/types';
import { publicationAuditData, publicationMetadata } from '@opencrane/projections-audit-links/publication';
import { delegationPublicId } from '@opencrane/projections-audit-links/delegation';
import {
  auditIdentifier as identifier, isDispatchEvent, dispatchStatus, safeAuditId as safeId, commandRef,
  visibleEventId,
} from '@opencrane/projections-audit-links';
import {
  maintenanceAuditData, maintenanceMetadata, maintenanceStatus,
} from '@opencrane/projections-audit-outcomes/maintenance';
import {
  routineAuditData, routineIsAnchor, routineMetadata, routineReference,
} from '@opencrane/projections-audit-links/routines';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { MaintenanceEventType } from '@opencrane/events-memory-records';
import { childResultPublished } from '@opencrane/events-conversations-children/publication';
import { EffectResolution } from '@opencrane/events-effects/values';

import { isDestinationRule } from './audit-filters.ts';

/** Check each event family and omit private command previews before indexing. */
export function auditData(event: EventEnvelope): Record<string, unknown> | undefined
{
  const dataSchema = z.record(z.string(), z.unknown());
  if (event.type === ComputerReportType.CommandRan) {
    const data = dataSchema.parse(event.data);
    const { view: _view, ...safeData } = data;
    return safeData;
  }
  if (event.type === MaintenanceEventType.Recorded) {
    return maintenanceAuditData(event);
  }
  if (event.type.startsWith('routine.')) {
    return routineAuditData(event);
  }
  if (event.type.startsWith('delegation.')) {
    // Earlier delegation formats have no verified link to a child turn.
    return;
  }
  if (event.type === childResultPublished) {
    return publicationAuditData(event);
  }
  if (event.type === EffectEventType.Resolved) {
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

/** Reject a resolution if its actor or reservation does not match the recorded effect. */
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

/** Keep only non-negative whole cents that JavaScript can represent exactly. */
const amount = (value: unknown) => z.number().int().nonnegative().safe().safeParse(value).data;

const verifiedActorFields: Record<string, string> = {
  'effect.resolved': 'resolvedBy',
  'budget.ceiling_set': 'setBy',
  [ToolReviewEventType.ModeSet]: 'setBy',
  'member.invited': 'invitedBy',
  'member.role_changed': 'changedBy',
  'member.removed': 'removedBy',
  [teamCreated]: 'createdBy',
  'ownership.transferred': 'transferredBy',
  'ownership.stepped_down': 'memberId',
  'takeover.requested': 'requestedBy',
  'takeover.refused': 'actorId',
  'conversation.child_result_published': 'publishedBy',
  'routine.run_stop_requested': 'actorId',
};

/** Identify a person only when the recorded principal matches the verified field. */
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

/** Choose a safe reference when a history entry needs to conceal its internal event id. */
export function publicAuditId(event: EventEnvelope, data: Record<string, unknown>,
  anchor: boolean): string | null
{
  if (event.type === DelegationEventType.Completed)
    return delegationPublicId(event.id);
  if (event.type === MaintenanceEventType.Recorded && anchor) {
    return String(data['publicReference']);
  }
  if (routineIsAnchor(event.type) && anchor)
    return routineReference(event.id);
  return null;
}

/** Include the invitation operation without copying the address or submitted details. */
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

/** Select the member and role changes an administrator may see in history. */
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

/** Distinguish a policy decision from an observation by the gateway or Computer. */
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

/** Report the affected turn count without listing the turns in the history. */
function takeoverMetadata(event: EventEnvelope, data: Record<string, unknown>) {
  if (!event.type.startsWith('takeover.')) return {};
  const turns = z.array(identifier).safeParse(data['affectedTurnIds']).data;
  const generation = z.int().positive().safeParse(data['generation']).data;
  return { computerId: safeId(data['computerId']), generation,
    takeoverId: safeId(data['takeoverId']), leaseId: safeId(data['leaseId']),
    requesterEventId: safeId(data['requesterEventId']), affectedTurnCount: turns?.length };
}

/** Choose the visible status using the recorded outcome and any dispatch evidence. */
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

/** Name the two ways an administrator can settle an uncertain charge. */
const resolvedOutcome = z.enum(EffectResolution);

/** Select the fields an administrator may see, leaving private contents out of the row. */
export function metadata(event: EventEnvelope, d: Record<string, unknown>, position: number): AuditRecord
{
  let reason: AuditRecord['reason'];
  if (event.type !== DelegationEventType.Completed && typeof d['reason'] === 'string') {
    const reasons = new Map<string, AuditRecord['reason']>(Object.entries(auditReasons));
    reason = reasons.get(d['reason']) ?? withheldAuditText;
  }
  const cents = amount(d['amountCents'] ?? d['settledCents']);
  const digest = commandRef(event);
  let savedOutcome: AuditRecord['savedOutcome'];
  if (event.type === EffectEventType.Resolved) {
    savedOutcome = resolvedOutcome.parse(d['outcome']);
  }
  return { ...invitationMetadata(event, d), ...takeoverMetadata(event, d),
    ...membershipMetadata(event, d), ...publicationMetadata(event, d),
    ...(event.type === MaintenanceEventType.Recorded ? maintenanceMetadata(d) : {}),
    ...(event.type.startsWith('routine.') ? routineMetadata(event, d) : {}),
    // Keep a saved money choice separate from observations and budget settlement.
    savedOutcome,
    eventId: visibleEventId(event, d),
    type: event.type, position, recordedAt: event.time,
    actor: actor(event, d), ...(digest ? { commandRef: digest } : {}),
    source: auditSource(event),
    status: eventStatus(event, d),
    ...(reason ? { reason } : {}),
    ...(cents !== undefined ? { amountCents: cents } : {}) };
}
