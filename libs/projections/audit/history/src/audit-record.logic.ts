/**
 * @file Choose what an administrator may see about one event.
 *
 * The audit projection saves only the result, so private commands, arguments and contents never
 * reach the history table. These rules do not read the database.
 */
import { z } from 'zod';
import { TakeoverEvent } from '@opencrane/events-computers-control/control';
import { DecisionEventType } from '@opencrane/events-decisions';
import { centsSchema } from '@opencrane/events-fields';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { MemberEvent, memberCommandRefusedSchema } from '@opencrane/events-people-membership/records';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { RoutineEventType, routineFinishedSchema } from '@opencrane/events-routines-records';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { effectResolvedDataSchema, EffectEventType } from '@opencrane/events-effects';
import { DelegationEventType } from '@opencrane/events-computers/delegation';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { MemberRole, memberRoleSchema, teamCreated } from '@opencrane/events-people-membership';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  AuditActorKind, AuditMembershipOperation, AuditOutcome, AuditSource,
  auditReasons, auditRecordSchema, withheldAuditText,
} from '@opencrane/protocol-record-history';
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

import { isDestinationRule } from './audit-filters.ts';

/** Keep routine events on their own validation path, including unrecognised names. */
const routineEventPrefix = 'routine.';

/** Check each event family and omit private command previews before indexing. */
export function auditData(event: EventEnvelope): EventEnvelope['data'] | undefined
{
  if (event.type === ComputerReportType.CommandRan) {
    const { view: _view, ...safeData } = event.data;
    return safeData;
  }
  if (event.type === MaintenanceEventType.Recorded) {
    return maintenanceAuditData(event);
  }
  if (event.type.startsWith(routineEventPrefix)) {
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
    return parseResult.data;
  }
  return event.data;
}

/** Reject a resolution if its actor or reservation does not match the recorded effect. */
function resolutionData(event: EventEnvelope)
{
  const parsed = effectResolvedDataSchema.safeParse(event.data);
  if (!parsed.success) {
    // Keep private evidence and rejected fields out of projection errors.
    throw new Error('Invalid resolution audit event');
  }
  const data = parsed.data;
  if (event.source !== EventSource.Server || event.subject !== `effect-${data.permitId}` ||
      data.reservationId !== data.permitId || event.principal?.kind !== PrincipalKind.Human ||
      event.principal.id !== data.resolvedBy || !recordIdSchema.safeParse(data.resolvedBy).success ||
      !recordIdSchema.safeParse(data.permitId).success) {
    throw new Error('Invalid resolution audit event');
  }
  return data;
}

/** Require the principal to match this field before naming a person in the audit history. */
const verifiedActorFields: Record<string, string> = {
  [EffectEventType.Resolved]: 'resolvedBy',
  [BudgetEventType.CeilingSet]: 'setBy',
  [ToolReviewEventType.ModeSet]: 'setBy',
  [MemberEvent.Invited]: 'invitedBy',
  [MemberEvent.RoleChanged]: 'changedBy',
  [MemberEvent.Removed]: 'removedBy',
  [teamCreated]: 'createdBy',
  [OwnershipEventType.Transferred]: 'transferredBy',
  [OwnershipEventType.SteppedDown]: 'memberId',
  [TakeoverEvent.Requested]: 'requestedBy',
  [TakeoverEvent.Refused]: 'actorId',
  [childResultPublished]: 'publishedBy',
  [RoutineEventType.StopRequested]: 'actorId',
};

/** Identify a person only when the recorded principal matches the verified field. */
function actor(event: EventEnvelope, data: EventEnvelope['data']): AuditRecord['actor']
{
  const principal = event.principal;
  if (!principal)
    return { kind: AuditActorKind.Unverified };
  const principalId = safeId(principal.id);
  if (principal.kind === PrincipalKind.System || principal.kind === PrincipalKind.Agent) {
    const kind = principal.kind === PrincipalKind.System ? AuditActorKind.System : AuditActorKind.Agent;
    return principalId ? { kind, id: principalId } : { kind };
  }
  const fieldName = verifiedActorFields[event.type];
  const verifiedField = fieldName ? data[fieldName] : undefined;
  if (principalId && verifiedField === principalId)
    return { kind: AuditActorKind.Person, id: principalId };
  return { kind: AuditActorKind.Unverified };
}

const reference = z.string();

/** Choose a safe reference when a history entry needs to conceal its internal event id. */
export function publicAuditId(event: EventEnvelope, data: EventEnvelope['data'],
  anchor: boolean): string | null
{
  if (event.type === DelegationEventType.Completed)
    return delegationPublicId(event.id);
  if (event.type === MaintenanceEventType.Recorded && anchor) {
    return reference.parse(data['publicReference']);
  }
  if (routineIsAnchor(event.type) && anchor)
    return routineReference(event.id);
  return null;
}

/** Accept only the two commands used when inviting or admitting a member. */
const invitationOperation = memberCommandRefusedSchema.shape.operation;

/** Include the invitation operation without copying the address or submitted details. */
function invitationMetadata(event: EventEnvelope, data: EventEnvelope['data'])
{
  if (event.type !== MemberEvent.Invited && event.type !== MemberEvent.CommandRefused) {
    return {};
  }
  const operation = invitationOperation.safeParse(data['operation']).data;
  const role = memberRoleSchema.safeParse(data['role']).data;
  return {
    memberId: safeId(data['memberId']), invitationId: safeId(data['invitationId']),
    operation, role,
  };
}

/** Select the member and role changes an administrator may see in history. */
function membershipMetadata(event: EventEnvelope, data: EventEnvelope['data']): Partial<AuditRecord>
{
  const memberId = safeId(data['memberId']);
  switch (event.type) {
    case MemberEvent.Joined:
      return { operation: AuditMembershipOperation.Join, memberId,
        role: memberRoleSchema.safeParse(data['role']).data,
        invitationId: safeId(data['invitationId']) };
    case MemberEvent.Removed:
      return { operation: AuditMembershipOperation.Remove, memberId };
    case MemberEvent.RoleChanged:
      return { operation: AuditMembershipOperation.RoleChange, memberId,
        previousRole: memberRoleSchema.safeParse(data['previousRole']).data,
        newRole: memberRoleSchema.safeParse(data['newRole']).data };
    case OwnershipEventType.Transferred: {
      if (data['awaitingConfirmation'] === true) {
        return { operation: AuditMembershipOperation.TransferIntent, memberId };
      }
      return { operation: AuditMembershipOperation.Appointment, memberId, newRole: MemberRole.Owner };
    }
    case OwnershipEventType.Confirmed:
      return { operation: AuditMembershipOperation.OwnershipConfirmation, memberId,
        newRole: MemberRole.Owner,
        appointmentId: safeId(data['appointmentId']) };
    case OwnershipEventType.SteppedDown:
      return {
        operation: AuditMembershipOperation.StepDown,
        memberId,
        previousRole: MemberRole.Owner,
        newRole: MemberRole.Admin,
      };
    default:
      return {};
  }
}

/** Distinguish a policy decision from an observation by the gateway or Computer. */
function auditSource(event: EventEnvelope): AuditRecord['source']
{
  if (event.type === DecisionEventType.Recorded)
    return AuditSource.PermissionCheck;
  if (event.type === EffectEventType.Resolved || isDestinationRule(event))
    return AuditSource.Authoritative;
  if (event.type === DecisionEventType.ToolDispatchRecorded || /^(effect|gateway|egress)\./u.test(event.type))
    return AuditSource.Gateway;
  if (event.type.startsWith('agent.'))
    return AuditSource.Computer;
  return AuditSource.Authoritative;
}

/** Report the affected turn count without listing the turns in the history. */
function takeoverMetadata(event: EventEnvelope, data: EventEnvelope['data'])
{
  if (!event.type.startsWith('takeover.'))
    return {};
  const turnIds = z.array(identifier);
  const turns = turnIds.safeParse(data['affectedTurnIds']).data;
  const integer = z.int();
  const positive = integer.positive();
  const generation = positive.safeParse(data['generation']).data;
  return { computerId: safeId(data['computerId']), generation,
    takeoverId: safeId(data['takeoverId']), leaseId: safeId(data['leaseId']),
    requesterEventId: safeId(data['requesterEventId']), affectedTurnCount: turns?.length };
}

/** Read only outcomes that the history contract allows a member to see. */
const reportedOutcome = auditRecordSchema.shape.status;

/** Match the terminal outcome supplied by the saved routine record. */
const finishedOutcome = routineFinishedSchema.shape.outcome.enum;

/** Choose the visible status using the recorded outcome and any dispatch evidence. */
function eventStatus(event: EventEnvelope, data: EventEnvelope['data']): AuditRecord['status']
{
  if (isDispatchEvent(event.type))
    return dispatchStatus(data['outcome']);
  if (event.type === MaintenanceEventType.Recorded)
    return maintenanceStatus(data);
  if (event.type === RoutineEventType.OccurrenceSkipped ||
      event.type === RoutineEventType.OccurrencesMissed) {
    return AuditOutcome.NotDispatched;
  }
  if (event.type === RoutineEventType.Finished) {
    if (data['outcome'] === finishedOutcome.failed)
      return AuditOutcome.Error;
    if (data['outcome'] === finishedOutcome.succeeded &&
        data['resultReference'] !== undefined && Number.isSafeInteger(data['settledCents'])) {
      return AuditOutcome.Success;
    }
  }
  if (event.type.startsWith(routineEventPrefix) || event.type === EffectEventType.Uncertain)
    return AuditOutcome.Unknown;
  const status = reportedOutcome.safeParse(data['outcome']).data;
  return status ?? AuditOutcome.Recorded;
}

/** Name the two ways an administrator can settle an uncertain charge. */
const resolvedOutcome = effectResolvedDataSchema.shape.outcome;

/** Select the fields an administrator may see, leaving private contents out of the row. */
export function metadata(event: EventEnvelope, d: EventEnvelope['data'], position: number): AuditRecord
{
  let reason: AuditRecord['reason'];
  if (event.type !== DelegationEventType.Completed && typeof d['reason'] === 'string') {
    const reasons = new Map<string, AuditRecord['reason']>(Object.entries(auditReasons));
    reason = reasons.get(d['reason']) ?? withheldAuditText;
  }
  const cents = centsSchema.safeParse(d['amountCents'] ?? d['settledCents']).data;
  const digest = commandRef(event);
  let savedOutcome: AuditRecord['savedOutcome'];
  if (event.type === EffectEventType.Resolved) {
    savedOutcome = resolvedOutcome.parse(d['outcome']);
  }
  return { ...invitationMetadata(event, d), ...takeoverMetadata(event, d),
    ...membershipMetadata(event, d), ...publicationMetadata(event, d),
    ...(event.type === MaintenanceEventType.Recorded ? maintenanceMetadata(d) : {}),
    ...(event.type.startsWith(routineEventPrefix) ? routineMetadata(event, d) : {}),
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
