/** @file Select the identifiers that can safely link audit rows to people and related work. */
import { z } from 'zod';
import { sha256Hex } from '@opencrane/events/digest';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { AuditActorKind } from '@opencrane/protocol-record-history';
import type { AuditRecord } from '@opencrane/protocol-record-history/types';
import { routineOccurrenceKey } from './audit-routines.ts';

/** Accept bounded identifiers without exposing the original request or its arguments. */
export const auditIdentifier = z.string().regex(/^[\w:.-]{1,300}$/u);

/** Leave an unverified actor out of the index used to search for a person or agent. */
export function verifiedActorId(actor: AuditRecord['actor']): string | null | undefined
{
  if (actor?.kind === AuditActorKind.Unverified)
    return null;
  return actor?.id;
}

export function safeAuditId(value: unknown): string | undefined {
  return auditIdentifier.safeParse(value).data;
}

export function visibleEventId(event: EventEnvelope,
  data: Record<string, unknown>): string {
  if (event.type === 'memory.maintenance_recorded') return String(data['publicReference']);
  return event.id;
}

export function commandRef(event: EventEnvelope): string | undefined {
  if (event.type === 'memory.maintenance_recorded' || !event.commandId) return undefined;
  return sha256Hex(event.commandId);
}

function firstId(...values: unknown[]): string | undefined {
  const selected = values.find(value => value !== undefined);
  return safeAuditId(selected);
}

export function isDispatchEvent(type: string): boolean {
  return type === 'tool.dispatch_started' || type === 'tool.dispatch_recorded';
}

export function dispatchStatus(outcome: unknown): AuditRecord['status'] {
  if (outcome === 'outcome_unknown') {
    return 'unknown';
  }
  if (outcome === 'not_dispatched') {
    return 'not_dispatched';
  }
  return 'recorded';
}

export function auditLinks(event: EventEnvelope, data: Record<string, unknown>) {
  if (event.type.startsWith('routine.')) {
    return { request: routineOccurrenceKey(event, data), permit: undefined,
      approval: undefined, conversationId: undefined, turnId: undefined,
      requesterId: undefined };
  }
  if (event.type === 'memory.maintenance_recorded') {
    // Keep a private night separate from any caller-supplied chat links.
    return { request: undefined, permit: undefined, approval: undefined,
      conversationId: undefined, turnId: undefined, requesterId: undefined };
  }
  if (event.type.startsWith('delegation.')) {
    // Keep child work separate from every matching chat turn and envelope link.
    return { request: undefined, permit: undefined, approval: undefined,
      conversationId: undefined, turnId: undefined, requesterId: undefined };
  }
  if (event.type === 'conversation.child_result_published') {
    // Use only the reviewed publication payload; envelope links may name private work.
    return { request: undefined, permit: undefined, approval: undefined,
      conversationId: safeAuditId(data['conversationId']), turnId: safeAuditId(data['turnId']),
      requesterId: undefined };
  }
  const call = z.record(z.string(), z.unknown()).safeParse(data['modelCall']).data ?? {};
  const request = firstId(data['requestId'], call['requestId'], event.correlation.request);
  // Bind dispatch evidence to its saved request, never another attempt's correlation.
  const permit = isDispatchEvent(event.type) ? undefined :
    firstId(data['permitId'], event.correlation.permit);
  const approval = firstId(data['approvalId'], event.correlation.approval);
  const conversationId = firstId(data['conversationId'], call['conversationId'],
    event.correlation.conversation);
  const turnId = firstId(data['turnId'], call['turnId'], event.correlation.turn);
  const requesterId = firstId(data['requesterId'], call['requesterId'], data['requestedBy']);
  return { request, permit, approval, conversationId, turnId, requesterId };
}
