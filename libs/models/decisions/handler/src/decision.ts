/** @file Check each request against the active turn before granting a model or tool call. */

import { randomUUID } from 'node:crypto';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';

import { z } from 'zod';

import { computerCredentials } from '@opencrane/auth-computers/credentials';
import { tokenVerifier } from '@opencrane/auth-tokens';
import { AuthorityRefused, decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import { isScheduledTurn, TurnOriginRefused } from '@opencrane/authz-turns/origin';
import { readDecisionGrants } from '@opencrane/authz-grants/decisions';
import type { Binding } from '@opencrane/authz/client';
import { requireCurrentComputer, requireRecordedActiveTurn, requireSharedTurnTools }
  from '@opencrane/authz-turns/binding';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { DecisionOutcome, DecisionRoute } from '@opencrane/events-decisions';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import { CredentialOwner, maximumReleaseLifetimeMs, toolCallPurpose }
  from '@opencrane/events-tools-credentials/values';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { DecisionAudit } from '@opencrane/models-decision-audit';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';

import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';
import { internalRoutes } from '@opencrane/models-decisions-internal-routes';
import type {
  DecisionHandlerOptions, DecisionServiceIdentity, ToolPermitIssuer,
} from '@opencrane/models-decisions-contracts';
import { decisionFailureSchema, privateDecisionReason, decisionRefusalBody, respondDecisionUnavailable }
  from '@opencrane/models-decisions-refusals';
import { readBody, requireConnectedClient } from '@opencrane/models-decision-request';
import {
  legacyTurnSchema, requireManagedTurnClaims, decisionRoute, DecisionPath, DecisionDestination,
  toolPermissionTarget,
} from '@opencrane/models-decisions-turn-claims/token';
import { egressRequests } from '@opencrane/models-decisions-egress/capability';
import { modelPermission } from '@opencrane/models-providers-policy';
import { approvalDecision } from '@opencrane/tools-approval-decisions';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { BudgetRefused } from '@opencrane/budgets-root/refusal';
import { turnRootBinding } from '@opencrane/budgets-root';
import { refuseCallRetry, grantModelCall } from '@opencrane/models-decisions-retries';
import { sendStandInReply } from '@opencrane/models-chatgpt-stand-in-replies';
import { confirmDecisionAccess, decisionActivity, decisionHistoryDeadline,
  queuedPosition, requireActiveConversationTurn }
  from '@opencrane/models-decisions-activity';
import { decisionContext, decisionIdentity, modelAdmission, personalToolActivity }
  from '@opencrane/models-decisions-model-admission';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { parseMcpCall, requireMcpThread } from '@opencrane/protocol-tools-requests/call';
import { mcpPolicy } from '@opencrane/tools-mcp-policy';
import { prepareMemoryContext, prepareMemorySend } from '@opencrane/models-decisions-memory/context';
import { prepareMemoryDecision, memoryAccessStarted } from '@opencrane/models-decisions-memory/request';
import { checkNativeCall } from '@opencrane/models-decisions-native-delegation';
import { preparePersonalCall } from '@opencrane/models-decisions-personal-tools';
import type { PersonalToolContext } from '@opencrane/tools-credentials-selection/types';
import { prepareTurnAllocation } from '@opencrane/models-decisions-turn-claims/allocation';
import { priceTableId } from '@opencrane/models-pricing';
import { personalToolAccess, toolAccessWithinDeadline } from '@opencrane/models-decisions-tool-preparation';
import { personalToolPolicy } from '@opencrane/tools-personal-permissions';

const decisionWindowMs = 2000;
const loadedMemoryWindowMs = 10_000;
const toolModel = 'mcp-zero-cost';
const organisationPayer = 'organisation';
const toolResource = 'mcp_server';
const budgetExhausted = 'budget_exhausted';

/** Identify the last check reached without putting credentials or request bodies in the log. */
const Stage = {
  Credentials: 'credentials',
  Claims: 'turn_claims',
  History: 'turn_history',
  ActiveTurn: 'active_turn',
  Grants: 'grants',
  Memory: 'memory',
  Authority: 'authority',
  Access: 'access_and_budget',
} as const;

type RequestStage = typeof Stage[keyof typeof Stage];
type Destination = NonNullable<ReturnType<typeof decisionRoute>>;
type Services = ReturnType<typeof decisionServices>;
type PendingRequest = ReturnType<typeof beginRequest>;
type VerifiedTurn = Awaited<ReturnType<typeof verifyTurn>>;
type PreparedCall = Awaited<ReturnType<typeof prepareCall>>;
type BoundPolicy = ReturnType<ToolPermitIssuer['bindPolicy']>;

const memoryPayer = z.object({
  payingGroupId: computerTurnStartedDataSchema.options[0].shape.payingGroupId.unwrap(),
});

/** A Memory dispatch needs a non-empty payer even though it incurs no model charge. */
function memoryPayingGroup(turn: StoredEvent)
{
  const payer = readEventFields(turn.event, memoryPayer);
  if (!payer.success)
    throw payer.error;
  return payer.data.payingGroupId;
}

/** Require the current computer and an open turn before reading private context. */
function activeTurn(turnToken: z.infer<typeof legacyTurnSchema>,
  facts: Awaited<ReturnType<typeof decisionActivity>>['computer'],
  computerSequence: number)
{
  if (facts.control)
    throw new Error('Computer control is pending');
  requireCurrentComputer(facts.lifecycle, computerSequence);
  return requireRecordedActiveTurn(turnToken, facts.firstStart, facts.firstClose);
}

/** Share identity checks and the private routes across calls to this listener. */
function decisionServices(
  actor: BudgetActor, identity: DecisionServiceIdentity, binding: Binding,
  options: DecisionHandlerOptions, confirmation?: ChatGptPlanConfirmation,
)
{
  const { providers, personalPreparation, egress, logger, permits } = options;
  const routes = { identity, binding, providers };
  const verifier = tokenVerifier(identity.jwks, identity.issuer);
  const credentials = computerCredentials(actor.store, verifier, actor.silo);
  const handleEgress = egressRequests(actor, identity, binding, egress);
  return {
    actor, identity, binding, confirmation, providers, personalPreparation, logger,
    routes, credentials, handleEgress, permits,
  };
}

/** Keep the deadline and audit tied to exactly one incoming request. */
function beginRequest(services: Services, req: IncomingMessage, res: ServerResponse)
{
  const { actor } = services;
  const started = actor.store.clock.now();
  const isTool = req.url?.startsWith(DecisionPath.Tool);
  const route = isTool ? DecisionRoute.Mcp : DecisionRoute.Model;
  const audit = new DecisionAudit(actor.store, actor.silo, route);
  const progress: { stage: RequestStage } = { stage: Stage.Credentials };
  return { services, req, res, started, route, audit, progress };
}

/** Run the same credential, turn and spending checks with or without an HTTP listener. */
export function decisionHandler(
  actor: BudgetActor, identity: DecisionServiceIdentity, binding: Binding,
  options: DecisionHandlerOptions, confirmation?: ChatGptPlanConfirmation,
): RequestListener
{
  const services = decisionServices(actor, identity, binding, options, confirmation);

  /** Keep relay requests out of the new decision path. */
  function handleRequest(req: IncomingMessage, res: ServerResponse)
  {
    if (services.handleEgress(req, res))
      return;
    const pending = beginRequest(services, req, res);
    void respond(pending);
  }
  return handleRequest;
}

/** Check the turn and its history before starting the short access check. */
const verifyTurn = async (pending: PendingRequest, destination: Destination) =>
{
  const { services, req, started, route, progress } = pending;
  const { actor, credentials, identity, binding } = services;
  const memoryRoute = req.url === DecisionPath.Memory;
  const managedRoute = req.url === DecisionPath.Managed;
  const decisionDeadline = started + decisionWindowMs;
  const checked = await credentials.check(req.headers, undefined, decisionDeadline);
  const callIdentity = decisionIdentity(checked);
  const { computer, turnToken } = callIdentity;
  progress.stage = Stage.Claims;
  const nativeTurn = {
    computer, turn: turnToken, computerSequence: checked.sequence, started, deadline: decisionDeadline,
  };
  await checkNativeCall(actor.store, binding, nativeTurn);
  const managedTurn = requireManagedTurnClaims(checked.turn, managedRoute);
  // Read managed history before starting the short access check.
  const scheduled = isScheduledTurn(turnToken.conversation);
  const historyDeadline = decisionHistoryDeadline(
    managedRoute || memoryRoute, decisionDeadline, scheduled);
  progress.stage = Stage.History;
  const history = { deadline: historyDeadline, conversationHistory: identity.conversationHistory,
    personalReply: destination.kind === DecisionDestination.Personal ||
      (route === DecisionRoute.Mcp && turnToken.useChatGptPlan === true) };
  let activity = await decisionActivity(actor.store, actor.silo, computer.assistant,
    turnToken.conversation, turnToken.turn, history, managedTurn);
  progress.stage = Stage.ActiveTurn;
  requireManagedTurnClaims(checked.turn, !history.personalReply && activity.managedCallsEnabled);
  const conversation = activity.conversation;
  requireActiveConversationTurn(conversation, turnToken.turn);
  const turn = activeTurn(turnToken, activity.computer, checked.sequence);
  // Refuse shared tools before preparing any private Memory history or credentials.
  if (route === DecisionRoute.Mcp) {
    requireSharedTurnTools(turnToken.sharingClass);
    activity = await personalToolActivity(callIdentity, activity, turn,
      identity.chatGptGrants, historyDeadline);
  }
  const admittedAt = queuedPosition(conversation, turn);
  const root = turnRootBinding(actor.state, turnToken.conversation, turnToken.turn);
  progress.stage = Stage.Grants;
  const grants = await modelGrantHistory(actor, turnToken.model, route, historyDeadline);
  const memoryClaims = { silo: actor.silo, requester: turnToken.requester,
    assistant: computer.assistant, computer: computer.computer, generation: computer.generation,
    conversation: turnToken.conversation, turn: turnToken.turn, thread: turnToken.thread };
  const allocation = await prepareTurnAllocation(actor, memoryClaims, conversation, turn);
  return {
    activity, callIdentity, computer, turnToken, turn, conversation, grants, memoryClaims,
    managedRoute, memoryRoute, admittedAt, root, allocation,
  };
};

/** Prepare private context before checking access. Use one deadline for all final checks. */
async function prepareCall(pending: PendingRequest, verified: VerifiedTurn)
{
  const { services, req, audit, route, started, progress } = pending;
  const { actor, identity, binding, personalPreparation } = services;
  const { memoryClaims, conversation, turnToken, computer, activity, grants,
    managedRoute, memoryRoute, allocation } = verified;
  const { requestId } = audit;
  progress.stage = Stage.Memory;
  const memory = await prepareLoadedMemory(actor.store, binding, memoryClaims,
    conversation, performance.now() + loadedMemoryWindowMs);
  const raw = await readBody(req);
  let preparedPersonal: PersonalToolContext | undefined;
  if (route === DecisionRoute.Mcp && !memoryRoute) {
    const personalRequest = { assistantId: computer.assistant, url: req.url, body: raw,
      credentials: personalPreparation?.() };
    preparedPersonal = await preparePersonalCall(actor.store, binding, turnToken, personalRequest);
  }
  const memoryRequest = { memoryRoute, raw, headers: req.headers, requestId };
  const preparationServices = { identity, preparationRoute: services.permits?.preparationRoute };
  const preparedMemory = await prepareMemoryDecision(actor.store, binding, memoryClaims,
    memoryRequest, preparationServices);
  const { preparation, reads: memoryReads } = preparedMemory;
  const subjects = [`member-${turnToken.requester}`, `assistant-${computer.assistant}`];
  const historyPrepared = managedRoute || memory.loaded || allocation !== undefined;
  const accessStarted = preparedPersonal ? actor.store.clock.now() :
    memoryAccessStarted(historyPrepared, started, preparation, actor.store.clock);
  progress.stage = Stage.Authority;
  const authority = await decisionAuthorityFence(actor.store, accessStarted,
    subjects, turnToken.requester, computer.assistant, grants);
  /** Recheck the recorded turn before dispatch using the original access deadline. */
  async function confirmTurnOrigin()
  {
    await allocation?.confirm(authority.deadline);
  }
  const approval = { needed: false };
  /** Check for a saved prohibition before checking the member's current permissions. */
  async function confirmAccess()
  {
    await confirmTurnOrigin();
    await confirmDecisionAccess(activity, authority, approval.needed, true);
  }
  const snapshot = { include: authority.include, head: authority.head,
    deadline: authority.deadline };
  const access = Object.assign(confirmAccess, snapshot);
  const confirmLoadedMemory = memory.confirm.bind(undefined, access);
  const fresh = Object.assign(confirmLoadedMemory, snapshot);
  audit.context = { requesterId: turnToken.requester, assistantId: computer.assistant };
  audit.correlation = { conversationId: turnToken.conversation, turnId: turnToken.turn };
  audit.contextDigest = sha256HexOfJson([computer, turnToken]);
  return {
    ...verified, raw, memory, memoryReads, preparation, preparedPersonal, approval,
    fresh, confirmTurnOrigin,
  };
}

/** Never authorise a tool when there is no gateway to honour its permit. */
function toolPermits(services: Services): ToolPermitIssuer
{
  if (!services.permits)
    throw new Error('Tool permits unavailable');
  return services.permits;
}

/** Sign the loaded Memory only after checking stops, saving the decision and rechecking access. */
async function memoryDecision(pending: PendingRequest, prepared: PreparedCall)
{
  const { req, res, services, audit } = pending;
  const { actor, binding, identity } = services;
  const permits = toolPermits(services);
  const { requestId } = audit;
  const { memoryClaims, raw, fresh, memoryReads, computer, turnToken, turn,
    admittedAt, root, confirmTurnOrigin, preparation } = prepared;
  if (!identity.memory)
    throw new Error('Memory signing unavailable');
  const memory = await prepareMemoryContext(actor.store, binding, memoryClaims, raw,
    req.headers, fresh.deadline, requestId, fresh.include, memoryReads);
  const policy = permits.bindPolicy(memory.policy);
  audit.contextDigest = memory.contextDigest;
  audit.callId = memory.callId;
  const modelCall = { model: toolModel, priceTableId, requestId,
    computerId: computer.computer, generation: computer.generation,
    assistantId: computer.assistant, requesterId: turnToken.requester,
    conversationId: turnToken.conversation, turnId: turnToken.turn, threadId: turnToken.thread,
    payingGroupId: memoryPayingGroup(turn), contextDigest: audit.contextDigest };
  await actor.checkBudget(modelCall, fresh, admittedAt, root.rootId);
  const decisionId = await audit.record(DecisionOutcome.Allow, 'memory_read_allowed');
  const budget = { modelCall, decisionId, admittedAt, ...root, confirmTurnOrigin };
  await fresh();
  const preparedPayload = { ...memory.payload, ...preparation };
  const memorySend = prepareMemorySend(preparedPayload, identity.memory.memoryContext);
  const permit = {
    policy, body: raw, requestId, confirmAccess: fresh, accessDeadline: fresh.deadline,
    budget, memory: memorySend,
  };
  permits.setPermit(res, DecisionOutcome.Allow, permit);
  res.setHeader(DecisionRefusal.RequestIdHeader, requestId);
  res.end('{}');
}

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
async function toolDecision(pending: PendingRequest, prepared: PreparedCall)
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

/** Reserve paid calls against the request ID that obtained the original reservation. */
async function modelDecision(
  pending: PendingRequest, prepared: PreparedCall, destination: Destination,
)
{
  const { req, res, services, audit } = pending;
  const { actor, binding, providers, confirmation } = services;
  const { raw, managedRoute, activity, fresh, turn, conversation, grants, callIdentity,
    turnToken, admittedAt, confirmTurnOrigin } = prepared;

  /** Save the permit under the original request when recovering a reservation. */
  async function allowModel(reservation: string, originalRequestId: string)
  {
    audit.requestId = originalRequestId;
    return audit.record(DecisionOutcome.Allow, 'model_allowed', reservation);
  }
  const request = { raw, managedRoute, managedCallsEnabled: activity.managedCallsEnabled,
    fresh, conversation, turn, grants };
  const admission = await modelAdmission(actor, binding, callIdentity, request, confirmation);
  if (destination.kind === DecisionDestination.Personal) {
    requireConnectedClient(req, res);
    return sendStandInReply(res, admission, destination.grants);
  }
  if (admission.payer !== organisationPayer)
    throw new AuthorityRefused('Personal dispatch unavailable');
  const { call } = admission;
  audit.contextDigest = call.contextDigest;
  const { credential, modelCall } = await modelPermission(
    call, audit.requestId, turnToken, activity, fresh.deadline, providers);
  requireConnectedClient(req, res);
  const granted = await grantModelCall(actor, modelCall, raw,
    fresh, admittedAt, allowModel);
  await confirmTurnOrigin();
  const reservation = granted.reservationId;
  audit.requestId = granted.requestId;
  res.setHeader(DecisionRefusal.RequestIdHeader, audit.requestId);
  if (credential !== undefined)
    res.setHeader('x-provider-key', credential);
  res.setHeader('x-reservation-id', reservation);
  res.end('{}');
}

/** Issue permission only for requests from Agent Gateway. */
async function decide(pending: PendingRequest)
{
  const { req, res, services, progress, route } = pending;
  const { actor, identity, routes, confirmation } = services;
  res.setHeader('content-type', 'application/json');
  if (await internalRoutes(req, res, actor, routes))
    return;
  const destination = decisionRoute(req.url, identity.chatGptGrants, confirmation);
  if (!destination || req.method !== 'POST') {
    res.writeHead(404);
    res.end();
    return;
  }
  const verified = await verifyTurn(pending, destination);
  const prepared = await prepareCall(pending, verified);
  progress.stage = Stage.Access;
  if (prepared.memoryRoute)
    return memoryDecision(pending, prepared);
  if (route === DecisionRoute.Mcp)
    return toolDecision(pending, prepared);
  return modelDecision(pending, prepared, destination);
}

/** Use the same safe response for an uncertain audit and a failed refusal append. */
function auditFailure(res: ServerResponse)
{
  res.writeHead(503);
  res.end(DecisionRefusal.AuditUnavailable);
}

/** Report the first failure without replacing an uncertain audit or retrying a dispatch. */
async function respond(pending: PendingRequest)
{
  const { res, audit, services, progress, started, route } = pending;
  try
  {
    await decide(pending);
  }
  catch (failure)
  {
    const { requestId } = audit;
    const error = decisionFailureSchema.safeParse(failure).data;
    if (refuseCallRetry(error, res, audit.attempted))
      return;
    const capped = error instanceof BudgetRefused;
    const originRefused = error instanceof TurnOriginRefused;
    const accessRefused = error instanceof AuthorityRefused;
    const reason = capped ? budgetExhausted : privateDecisionReason(error);
    const elapsedMs = Math.round(performance.now() - started);
    const diagnostic = { requestId, route, stage: progress.stage, reason, elapsedMs };
    services.logger.warn(diagnostic, 'Gateway request refused');
    const preserveRefusal = originRefused || accessRefused;
    try
    {
      if (!audit.attempted)
      {
        const denial = capped ? budgetExhausted : DecisionRefusal.Request;
        await audit.record(DecisionOutcome.Deny, denial);
      }
      else if (!capped && !(error instanceof LoadedMemoryRefused) && !preserveRefusal)
        return auditFailure(res);
    }
    catch
    {
      // A confirmed access or turn refusal is still final when its audit cannot be saved.
      if (!preserveRefusal)
        return auditFailure(res);
    }
    res.setHeader(DecisionRefusal.RequestIdHeader, requestId);
    if (respondDecisionUnavailable(res, error, requestId))
      return;
    res.setHeader(DecisionRefusal.DecisionHeader, DecisionRefusal.Marker);
    res.writeHead(capped ? 402 : 403);
    const refusal = decisionRefusalBody(error, requestId);
    res.end(JSON.stringify(refusal));
  }
}

/** Only model calls need the model's grant history. */
async function modelGrantHistory(actor: BudgetActor, model: string, route: string,
  deadline: number)
{
  if (route !== DecisionRoute.Model)
    return undefined;
  return readDecisionGrants(actor.store, actor.silo, model, deadline);
}

/** Keep the refusal header on denied and pending calls. */
function markRefusedDecision(response: ServerResponse, allowed: boolean)
{
  if (!allowed)
    response.setHeader(DecisionRefusal.DecisionHeader, DecisionRefusal.Marker);
}
