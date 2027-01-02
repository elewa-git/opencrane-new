/** @file Check that the routine owner approved this exact company tool call for one use. */
import { isDeepStrictEqual } from 'node:util';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { EventSource, isModelsWorker, PrincipalKind } from '@opencrane/events-envelope';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import {
  ApprovalChoice, ApprovalEventType, approvalDecidedDataSchema, approvalUsedDataSchema,
} from '@opencrane/events-tools-approvals/decision';
import type { CompanyCredentialRelease as Release } from '@opencrane/events-tools-credentials/types';

type Ask = ReturnType<typeof toolApprovalRequestedDataSchema.parse>;

/** Limit a routine owner's approval to fifteen minutes from the request. */
const maximumApprovalLifetimeMs = 900_000;

/** Require one request, one decision and one use in the complete approval stream. */
const approvalRecordCount = 3;

/** Require Models to record both ends of the exchange and the owner to decide through Server. */
function approvalWriters(requested: StoredEvent, decided: StoredEvent, used: StoredEvent,
  ownerId: string)
{
  return requested.event.type === ApprovalEventType.Requested && isModelsWorker(requested.event) &&
    decided.event.type === ApprovalEventType.Decided && decided.event.source === EventSource.Server &&
    decided.event.principal?.kind === PrincipalKind.Human && decided.event.principal.id === ownerId &&
    used.event.type === ApprovalEventType.Used && isModelsWorker(used.event);
}

/** Accept the original owner's approval only when the approved permit consumed it once. */
function consumedApproval(rows: StoredEvent[], release: Release)
{
  const [requested, decided, used] = rows;
  if (rows.length !== approvalRecordCount || !requested || !decided || !used ||
      !approvalWriters(requested, decided, used, release.ownerId)) {
    return undefined;
  }
  const request = toolApprovalRequestedDataSchema.safeParse(requested.event.data);
  const decision = approvalDecidedDataSchema.safeParse(decided.event.data);
  const use = approvalUsedDataSchema.safeParse(used.event.data);
  if (!request.success || !decision.success || !use.success) {
    return undefined;
  }
  if (decision.data.approvalId !== release.approvalId ||
      decision.data.decidedBy !== release.ownerId ||
      decision.data.decision !== ApprovalChoice.Approved ||
      use.data.approvalId !== release.approvalId || use.data.permitId !== release.permitId) {
    return undefined;
  }
  return { requested, decided, used, request: request.data };
}

/** Compare the routine and account under review with the release. */
function matchingRoutineBinding(saved: Ask, release: Release)
{
  const expected = {
    routineId: release.routineId, occurrenceId: release.occurrenceId,
    rootId: release.rootId, threadId: release.threadId,
    payingGroupId: release.payingGroupId, profileId: release.profileId,
    profileRevision: release.profileRevision,
    connectionRevision: release.connectionRevision,
    selectionRevision: release.selectionRevision,
    companyAccountId: release.companyAccountId,
    accountDigest: release.accountDigest, scopeDigest: release.scopeDigest,
    destinationDigest: release.destinationDigest,
  };
  return isDeepStrictEqual(saved.routine, expected);
}

/** Compare the people and conversation under review with the release. */
function matchingAskIdentity(saved: Ask, release: Release)
{
  return saved.approvalId === release.approvalId &&
    saved.requesterId === release.ownerId &&
    saved.assistantId === release.assistantId &&
    saved.conversationId === release.conversationId && saved.turnId === release.turnId;
}

/** Compare the reviewed tool and arguments with the release. */
function matchingAskTool(saved: Ask, release: Release)
{
  return saved.serverId === release.serverId && saved.tool === release.toolName &&
    saved.connectionId === release.connectionId && saved.profile === release.profileId &&
    saved.schemaDigest === release.schemaDigest &&
    saved.toolRevision === release.toolRevision &&
    saved.policySequence === release.policyRevision &&
    saved.argumentsDigest === release.argumentsDigest && !saved.missingFields?.length;
}

/** Check that both the decision and its use fell within the permitted approval period. */
function timelyApproval(requested: StoredEvent, decided: StoredEvent, used: StoredEvent,
  expiresAt: number, release: Release)
{
  const lifetime = expiresAt - Date.parse(requested.event.time);
  return lifetime > 0 && lifetime <= maximumApprovalLifetimeMs &&
    Date.parse(decided.event.time) <= expiresAt &&
    Date.parse(used.event.time) <= expiresAt && release.expiresAt <= expiresAt;
}

/**
 * Return the use position and expiry when this exact call has the owner's approval.
 * Supply the complete approval history. The caller must still check expiry against its clock.
 */
export function companyApprovalFacts(rows: StoredEvent[], release: Release)
{
  const approval = consumedApproval(rows, release);
  if (!approval)
    return undefined;
  const { requested, decided, used, request } = approval;
  const expiresAt = Date.parse(request.expiresAt);
  if (!matchingRoutineBinding(request, release) ||
      !matchingAskIdentity(request, release) || !matchingAskTool(request, release) ||
      !timelyApproval(requested, decided, used, expiresAt, release)) {
    return undefined;
  }
  return { position: used.sequence, expiresAt };
}
