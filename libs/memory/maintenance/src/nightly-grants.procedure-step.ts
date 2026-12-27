/** @file Check that the member and their personal assistant may both do the nightly work. */
import { grantStream, memberAuthorisation, ResourceSubject } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { MaintenanceReason } from '@opencrane/events-memory-records';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { readAssistant } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { MemberAccessStatus } from '@opencrane/people/member-refusal';

import { MaintenanceRootRefused } from './maintenance-refusal.logic.ts';
import type { AccessKind, Binding, Recipient } from './models/nightly-access.model.ts';
import { grantFields } from './nightly-records.schema.ts';

/** Require the grant to belong to this resource and account for later revocations. */
function latestGrant(
  rows: StoredEvent[],
  kind: Recipient,
  id: string,
  resourceType: AccessKind,
  resourceId: string,
)
{
  let active: StoredEvent | undefined;
  for (const row of rows) {
    const data = grantFields.parse(row.event.data);
    if (data.resourceType !== resourceType || data.resourceId !== resourceId ||
        row.event.subject !== grantStream(resourceType, resourceId)) {
      throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
    }
    if (data.granteeId !== id ||
        (data.granteeKind !== undefined && data.granteeKind !== kind)) {
      continue;
    }
    if (row.event.type === GrantEventType.Given && data.granteeKind === kind) {
      active = row;
    }
    if (row.event.type === GrantEventType.Revoked) {
      active = undefined;
    }
  }
  return active;
}

/** Confirm that both grants have reached the permission service and still allow use. */
export async function requireGrant(
  options: MemoryOptions,
  binding: Binding,
  kind: AccessKind,
  resourceId: string,
  rows: StoredEvent[],
)
{
  const { memberId: requester, assistantId } = binding;
  const member = latestGrant(rows, GranteeKind.Member, requester, kind, resourceId);
  const assistant = latestGrant(rows, GranteeKind.Assistant, assistantId, kind, resourceId);
  if (!member || !assistant)
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  const auth = memberAuthorisation(options.binding);
  if (!await auth.applied(member.event.id) || !await auth.applied(assistant.event.id)) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  const memberUse = await auth.use(ResourceSubject.Person, requester, kind, resourceId);
  const assistantUse = await auth.use(ResourceSubject.Assistant, assistantId, kind, resourceId);
  if (memberUse.status === MemberAccessStatus.Unavailable ||
      assistantUse.status === MemberAccessStatus.Unavailable) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  if (!memberUse.allowed || !assistantUse.allowed) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  }
}

/** Require a personal assistant that still acts for this member and payer. */
export async function requireAssistantAccess(options: MemoryOptions, binding: Binding)
{
  const requester = binding.memberId;
  const assistantId = binding.assistantId;
  const { assistant, created } = await readAssistant(options, assistantId);
  if (assistant.ownerId !== requester || assistant.kind !== AssistantKind.Personal ||
      (assistant.payingGroupId &&
        assistant.payingGroupId !== binding.payingGroupId)) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
  }
  const auth = memberAuthorisation(options.binding);
  if (!await auth.applied(created.id)) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  const acting = await auth.actsFor(requester, assistantId);
  if (acting.status === MemberAccessStatus.Unavailable) {
    throw new MaintenanceRootRefused(MaintenanceReason.AccessUnavailable);
  }
  if (!acting.allowed)
    throw new MaintenanceRootRefused(MaintenanceReason.AccessDenied);
}
