/**
 * @file
 * Decide whether a turn may call a connected tool.
 *
 * The answer can be yes, no or wait for approval. When a member's own account is used, the permit
 * also says exactly which saved credential may be released.
 */
import { randomUUID } from 'node:crypto';

import { DecisionOutcome } from '@opencrane/events-decisions';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import {
  CredentialOwner,
  maximumReleaseLifetimeMs,
  toolCallPurpose,
} from '@opencrane/events-tools-credentials/values';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';
import { toolPermissionTarget } from '@opencrane/models-decisions-turn-claims/token';
import { approvalDecision } from '@opencrane/tools-approval-decisions';
import { decisionContext } from '@opencrane/models-decisions-model-admission';
import { parseMcpCall, requireMcpThread } from '@opencrane/protocol-tools-requests/call';
import { mcpPolicy } from '@opencrane/tools-mcp-policy';
import {
  personalToolAccess,
  toolAccessWithinDeadline,
} from '@opencrane/models-decisions-tool-preparation';
import { personalToolPolicy } from '@opencrane/tools-personal-permissions';

import type { PreparedCall } from './models/prepared-call.model.ts';
import { markRefusedDecision, toolModel, toolPermits } from './permit-reply.infra.ts';
import type { PendingRequest } from './models/pending-request.model.ts';
import type { BoundPolicy } from './models/bound-policy.model.ts';

const toolResource = 'mcp_server';

/** Limit a personal credential release to the shorter of the lease and account lifetimes. */
function personalRelease(
  prepared: PreparedCall, policy: BoundPolicy, requestId: string,
  serverId: string, connectionId: string,
): PersonalCredentialRelease | undefined
{
  if (!policy.personal)
    return;
  const { computer, turnToken } = prepared;
  const selected = policy.personal;
  const issuedAt = Date.now();
  return {
    requestId, permitId: requestId, leaseId: randomUUID(), purpose: toolCallPurpose,
    userId: turnToken.requester, ownerId: turnToken.requester, ownerKind: CredentialOwner.Personal,
    assistantId: computer.assistant, computerId: computer.computer,
    computerGeneration: computer.generation, conversationId: turnToken.conversation,
    turnId: turnToken.turn, threadId: turnToken.thread, serverId,
    connectionId, toolName: policy.name,
    argumentsDigest: sha256HexOfJson(policy.args.canonical),
    profileId: selected.profileId, profileRevision: selected.profileRevision,
    selectionRevision: selected.selectionRevision, generation: selected.generation,
    policyRevision: selected.policyRevision, accountDigest: selected.accountDigest,
    scopeDigest: selected.scopeDigest, issuedAt,
    expiresAt: Math.min(issuedAt + maximumReleaseLifetimeMs, selected.expiresAt),
  };
}

/** Check the reviewed destination and spending stop before opening or consuming an approval. */
export async function toolDecision(pending: PendingRequest, prepared: PreparedCall)
{
  const { req, res, services, audit } = pending;
  const { actor, binding } = services;
  const permits = toolPermits(services);
  const { requestId } = audit;
  const { raw, fresh, turnToken, preparedPersonal, conversation, turn, computer, root,
    admittedAt, callIdentity, confirmTurnOrigin, activity, memory, approval } = prepared;
  const parsed = parseMcpCall(raw);
  const callId = parsed.call.params._meta.callId;
  audit.callId = callId;
  requireMcpThread(parsed.call, turnToken.thread);
  const { serverId, connectionId } = toolPermissionTarget(req.url);
  fresh.include(`mcp-${serverId}`);
  const reviewedPolicy = await mcpPolicy(
    actor.store, actor.silo, serverId, connectionId, parsed, req.headers, fresh.deadline,
    permits.acknowledged, preparedPersonal);
  const personalPolicy = await personalToolPolicy(actor, turnToken.requester, reviewedPolicy);
  const policy = permits.bindPolicy(personalPolicy);
  const logicalRequestId = sha256HexOfJson([actor.silo, turnToken.conversation,
    turnToken.turn, turnToken.thread, callId, serverId, connectionId,
    policy.name, policy.args.canonical, policy.revision]);
  audit.toolFacts = { logicalRequestId, serverId, toolName: policy.name };
  const needsApproval = policy.outcome === DecisionOutcome.Ask;
  approval.needed = needsApproval;
  const contextAccess = { resourceType: toolResource, resourceId: serverId,
    fresh, conversation, turn };
  const call = await decisionContext(actor, binding, callIdentity, contextAccess);
  audit.contextDigest = sha256HexOfJson([call.contextDigest, policy]);
  // Check stops before opening or consuming an approval. Zero-cost calls hold no money.
  const modelCall = { ...call, requestId, model: toolModel };
  await actor.checkBudget(modelCall, fresh, admittedAt, root.rootId);
  await fresh();
  const approvalBinding = {
    requesterId: turnToken.requester, assistantId: computer.assistant,
    conversationId: turnToken.conversation, turnId: turnToken.turn,
    serverId, connectionId,
  };
  const { outcome, reason, approvalId } = await approvalDecision(actor.store, actor.silo,
    approvalBinding, policy, actor.now, fresh, requestId, conversation);
  // Keep retries linked even when the agent assigns a new tool call ID.
  if (approvalId)
    audit.toolFacts.logicalRequestId = approvalId;
  const allowed = outcome === DecisionOutcome.Allow;
  const release = allowed
    ? personalRelease(prepared, policy, requestId, serverId, connectionId)
    : undefined;
  const permitId = allowed && (approvalId || release) ? requestId : undefined;
  const decisionId = await audit.record(outcome, reason, permitId, approvalId, release);
  const budget = { modelCall, decisionId, admittedAt, ...root, confirmTurnOrigin };
  const toolRequest = { requesterId: turnToken.requester, assistantId: computer.assistant,
    conversationId: turnToken.conversation, serverId, conversationRows: conversation };
  let access = toolAccessWithinDeadline(actor.store, binding, toolRequest, fresh);
  if (policy.personal) {
    const personalRequest = { ...toolRequest, activity, needsApproval, memory };
    access = personalToolAccess(actor.store, binding, personalRequest);
  }
  await fresh();
  const accessDeadline = policy.personal ? Infinity : fresh.deadline;
  const permit = {
    policy, body: raw, requestId, confirmAccess: access, accessDeadline, budget, release,
  };
  permits.setPermit(res, outcome, permit);
  res.setHeader(DecisionRefusal.RequestIdHeader, requestId);
  markRefusedDecision(res, allowed);
  res.writeHead(allowed ? 200 : 403);
  const reply = { reason, requestId, approvalId };
  res.end(JSON.stringify(reply));
}
