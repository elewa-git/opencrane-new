/** @file Decide when a saved tool approval no longer covers the pending request. */
import { z } from 'zod';

import { readComputerControl } from '@opencrane/auth-computers/summary';
import { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import { grantStream } from '@opencrane/authz/members';
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import { computerClaimed, computerReady, computerResumed }
  from '@opencrane/events-computers/lifecycle';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { ApprovalCancelReason } from '@opencrane/events-tools-approvals';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { grantRevokedDataSchema } from '@opencrane/events-grants';
import type { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import {
  ToolDiscoveryEventType,
  mcpServerDiscoveredDataSchema,
} from '@opencrane/events-tools-catalogue';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable }
  from '@opencrane/projections-tools-policy';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { history, wrongSilo } from '@opencrane/event-store/event-history';

type Request = z.infer<typeof toolApprovalRequestedDataSchema>;
type Reason = NonNullable<ApprovalCard['cancelReason']>;

/** Check whether the requester or assistant lost this grant after asking for approval. */
export async function approvalGrantRevoked(store: EventStore, silo: string, request: Request,
  requestPosition: number, deadline: number)
{
  const subject = grantStream(AssistantGrantResource.ToolServer, request.serverId);
  for await (const { event } of store.readStream(subject, requestPosition + 1, deadline)) {
    if (event.silo !== silo)
      throw new Error(wrongSilo);
    if (event.type !== GrantEventType.Revoked)
      continue;
    const grant = grantRevokedDataSchema.parse(event.data);
    if (grant.resourceType !== AssistantGrantResource.ToolServer ||
        grant.resourceId !== request.serverId)
      continue;
    const requester = grant.granteeId === request.requesterId &&
      (grant.granteeKind === undefined || grant.granteeKind === GranteeKind.Member);
    const assistant = grant.granteeId === request.assistantId &&
      (grant.granteeKind === undefined || grant.granteeKind === GranteeKind.Assistant);
    if (requester || assistant) {
      return true;
    }
  }
  return false;
}

/** Close an outdated approval and report the first saved change that explains why. */
export async function approvalPolicyChange(store: EventStore, silo: string, request: Request,
  deadline: number): Promise<{ closed: boolean; cancelReason?: Reason }>
{
  const rows = await history(store, `mcp-${request.serverId}`, silo, deadline);
  let policy = emptyToolPolicy();
  let cancelReason: Reason | undefined;
  for (const { event, sequence } of rows) {
    const next = applyToolPolicy(policy, event, sequence);
    if (next.policyRevision > request.policySequence &&
        next.policyRevision !== policy.policyRevision) {
      cancelReason ??= policyReason(event.type, event.data, request);
    }
    policy = next;
  }
  let published = policy.published;
  if (policy.publication)
    published = policy.configurationObservation !== undefined;
  // Keep consent tied to the reviewed publication, without requiring a running gateway.
  const currentPublication = { ...policy, published };
  const available = isToolPolicyAvailable(currentPublication);
  const closed = !available || policy.policyRevision !== request.policySequence ||
    policy.connectionId !== request.connectionId;
  if (!closed)
    return { closed };
  if (cancelReason)
    return { closed, cancelReason };
  // Leave missing evidence and clock-only catalogue expiry without an invented cause.
  return { closed };
}

/** Explain which change to the reviewed tool invalidates a pending approval. */
export function policyReason(type: string, data: EventPayload, request: Request): Reason | undefined
{
  if (type === ToolReviewEventType.Unpublished)
    return ApprovalCancelReason.Unpublished;
  if (type === ToolDiscoveryEventType.ToolsChanged)
    return ApprovalCancelReason.SchemaChanged;
  if (type === ToolDiscoveryEventType.Discovered) {
    const saved = mcpServerDiscoveredDataSchema.parse(data);
    if (saved.connectionId !== request.connectionId)
      return ApprovalCancelReason.ConnectionChanged;
    if (saved.accountMode !== request.profile)
      return ApprovalCancelReason.ProfileChanged;
    if (saved.schemaDigest !== request.schemaDigest)
      return ApprovalCancelReason.SchemaChanged;
    return ApprovalCancelReason.PolicyChanged;
  }
  const changesRules: readonly string[] = [
    ToolRegistrationEventType.Registered, ToolReviewEventType.Reviewed,
    ToolReviewEventType.Published,
    ToolRegistrationEventType.Rejected, ToolReviewEventType.ModeSet, ToolDiscoveryEventType.Checked,
  ];
  if (changesRules.includes(type))
    return ApprovalCancelReason.PolicyChanged;
  return undefined;
}

/** Recover the Computer generation that held the turn at the time of the request. */
const computerIdentityEvents = new Set<string>([computerClaimed, computerReady, computerResumed]);

const integer = z.int();
const generation = integer.positive();
const computerIdentity = z.object({
  assistantId: z.string(),
  computerId: z.string(),
  generation: generation.optional(),
});

/** Match the takeover to this turn and the same Computer generation as the request. */
export async function approvalTakenOver(store: EventStore, silo: string, request: Request,
  requestPosition: number, deadline: number)
{
  const control = await readComputerControl(store, silo, request.assistantId, deadline);
  if (!control || control.phase === ComputerControlPhase.Unverified ||
      control.assistantId !== request.assistantId ||
      !control.affectedTurnIds.includes(request.turnId))
    return false;
  const identity = await approvalComputerIdentity(store, silo, request, requestPosition, deadline);
  return identity?.assistantId === request.assistantId
    && identity.computerId === control.computerId && identity.generation === control.generation;
}

/** Recover the assignment just before the request, including older reports without a generation. */
async function approvalComputerIdentity(store: EventStore, silo: string, request: Request,
  requestPosition: number, deadline: number)
{
  let identity: z.infer<typeof computerIdentity> | undefined;
  const subject = `computer-${request.assistantId}`;
  for await (const row of store.readStream(subject, 1, deadline)) {
    if (row.event.silo !== silo)
      throw new Error(wrongSilo);
    if (row.sequence >= requestPosition)
      break;
    if (!computerIdentityEvents.has(row.event.type)) {
      continue;
    }
    const next = computerIdentity.parse(row.event.data);
    if (next.generation === undefined && identity?.computerId === next.computerId
      && identity.assistantId === next.assistantId) {
      next.generation = identity.generation;
    }
    identity = next;
  }
  return identity;
}
