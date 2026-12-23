import { personalPlanRoute, type PersonalPlanOptions } from './chatgpt/route.ts';
import type { ChatGptPlanConfirmation } from './admission/chatgpt/plan.ts';
import { sendStandInReply } from './chatgpt/stand-in.ts';
import { egressRequests, type EgressServiceIdentity } from './admission/egress-capability.ts';
import { sha256Hex } from '@opencrane/events/digest';
import type { DecisionConversationReader } from './admission/decision-conversation.ts';
import { decisionContext, decisionIdentity, digestContext, modelAdmission, personalToolActivity }
  from './decision-context.ts';
import { personalToolAccess, toolAccessWithinDeadline } from './tool-authority.ts';
import { createLogger, type Logger } from '@opencrane/observability';
import { prepareRoutineDispatch, RoutineDispatchRefused } from './routine-dispatch.ts';
import { privateDecisionReason, decisionRefusalBody, respondDecisionUnavailable } from './decision-refusal.ts';
import { prepareMemoryDecision, memoryAccessStarted } from './memory-prepare-request.ts';
import type { EgressRelayRegistry } from './admission/egress-relay.ts';
import { refuseCallRetry, grantModelCall } from './call-retry.ts';
import { turnRootBinding } from './budgets/root-budget.ts';
import { modelPermission } from './admission/providers/decision-provider.ts';
import { LoadedMemoryRefused, prepareLoadedMemory } from './loaded-memory.ts';
import { checkNativeCall } from './native-call-check.ts';
import { mcpDispatch, type McpDispatchOptions } from './mcp-dispatch.ts';
import { admitProviderVerification, runProviderVerification, verifyProviderCapability,
  type ProviderVerificationOptions } from './admission/providers/provider-verification.ts';
import { ProviderConflict, ProviderRefused, ProviderUnpriced } from './selection/providers/providers.ts';
import { configureBudget } from './budgets/budget-config.ts';
import { respondBudgetRefusal } from './budgets/budget-scope.ts';
import { approvalDecision } from './approvals.ts';
import { readBody, requireConnectedClient } from './admission/decision-request-body.ts';
import { AuthorityRefused, decisionAuthorityFence } from '@opencrane/authz';
import { readDecisionGrants, type Binding } from '@opencrane/authz';
import { confirmDecisionAccess, decisionActivity, decisionHistoryDeadline,
  queuedPosition, requireActiveConversationTurn }
  from './decision-activity.ts';
import { requireCurrentComputer, requireRecordedActiveTurn, requireSharedTurnTools }
  from './turn-binding-check.ts';
import { legacyTurnSchema, requireManagedTurnClaims, decisionRoute }
  from './admission/decision-turn-token.ts';
import { personalToolPolicy } from './tool-permissions.ts';
import { mcpPolicy, parseMcpCall, requireMcpThread } from './mcp.ts';
import { preparePersonalCall, type PersonalToolContext } from './personal-tool-context.ts';
import type { z as Zod } from 'zod';
import { prepareMemoryContext, prepareMemorySend } from './memory-context.ts';
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { JSONWebKeySet } from 'jose';
import { computerCredentials, tokenVerifier, type tokenIssuer } from '@opencrane/auth';
import type { ChildStartHandler } from './decision-child-start.ts';
import { maintenanceOrChildRoute, type MaintenancePrepare } from './decision-maintenance.ts';
import { z } from 'zod';
import { BudgetActor, BudgetRefused } from './budgets/actor.ts';
import { envelope } from '@opencrane/event-store';
import { models, priceTableId } from './selection/pricing.ts';
import { data, type toolCredentialReleaseSchema } from '@opencrane/events';

const id = legacyTurnSchema.shape.assistant;

function activeTurn(turnToken: z.infer<typeof legacyTurnSchema>,
  facts: Awaited<ReturnType<typeof decisionActivity>>['computer'],
  computerSequence: number) {
  if (facts.control) throw new Error('Computer control is pending');
  requireCurrentComputer(facts.lifecycle, computerSequence);
  return requireRecordedActiveTurn(turnToken, facts.firstStart, facts.firstClose);
}

function linkApprovalAttempt(tool: { logicalRequestId: string }, approvalId: string | undefined) {
  // Keep retries linked when Codex assigns a new call id.
  if (approvalId) tool.logicalRequestId = approvalId;
}

export type DecisionServiceIdentity = EgressServiceIdentity & PersonalPlanOptions & {
  conversationHistory: DecisionConversationReader;
  memory?: Pick<Awaited<ReturnType<typeof tokenIssuer>>, 'memoryContext'>;
};

type DispatchOptions = McpDispatchOptions & { childStart?: ChildStartHandler;
  maintenancePrepare?: MaintenancePrepare };

export interface DecisionHandlerOptions {
  providers?: ProviderVerificationOptions | undefined;
  dispatchOptions?: DispatchOptions | undefined;
  egress?: EgressRelayRegistry | undefined;
  logger: Pick<Logger, 'warn'>;
}

/** Start one decision service for signed account commands, model requests and gateway checks. */
export async function startDecision(
  actor: BudgetActor, identity: DecisionServiceIdentity,
  binding: Binding, port = 0, providers?: ProviderVerificationOptions,
  dispatchOptions?: DispatchOptions,
  egress?: EgressRelayRegistry,
  logger: Pick<Logger, 'warn'> = createLogger('gateway-decision'),
) {
  const options = { providers, dispatchOptions, egress, logger };
  const handle = decisionHandler(actor, identity, binding, options);
  const server = createServer(handle);
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Decision listen failed');
  /** Close active connections before waiting for the listener to stop. */
  async function close() {
    if (!server.listening) return;
    server.closeAllConnections();
    const closed = Promise.withResolvers<void>();
    server.close(error => error ? closed.reject(error) : closed.resolve());
    return closed.promise;
  }
  return { url: `http://127.0.0.1:${address.port}`, models, close };
}

/** Run the same credential, turn and spending checks with or without an HTTP listener. */
export function decisionHandler(actor: BudgetActor, identity: DecisionServiceIdentity,
  binding: Binding, options: DecisionHandlerOptions, confirmation?: ChatGptPlanConfirmation): RequestListener {
  const { providers, dispatchOptions, egress, logger } = options;
  const mcpSender = mcpDispatch(actor, dispatchOptions);
  const childStart = dispatchOptions?.childStart;
  const maintenancePrepare = dispatchOptions?.maintenancePrepare;
  const credentials = computerCredentials(actor.store, tokenVerifier(identity.jwks, identity.issuer), actor.silo);
  const handleEgress = egressRequests(actor, identity, binding, egress);
  return (req, res) => {
    if (handleEgress(req, res)) {
      return;
    }
    if (req.url?.startsWith('/dispatch/mcp/')) {
      void dispatchRequest(req, res, mcpSender);
      return;
    }
    const started = actor.store.clock.now();
    let stage = 'credentials';
    let auditedContext: { requesterId: string; assistantId: string } | undefined;
    // This records that a write was started; it does not mean the audit succeeded.
    let auditAttempted = false;
    let requestId: string = randomUUID();
    const route = req.url?.startsWith('/authorize/mcp/') ? 'mcp' : 'model';
    let contextDigest = sha256Hex('unverified');
    let callId: string | undefined;
    let toolFacts: { logicalRequestId: string; serverId: string; toolName: string } | undefined;
    let correlation: { conversationId: string; turnId: string } | undefined;
    /** Save the decision before releasing a permit. Refuse the call if the write fails. */
    const audit = async (outcome: 'allow' | 'ask' | 'deny', reason: string,
      permitId?: string, approvalId?: string,
      release?: Zod.infer<typeof toolCredentialReleaseSchema>) => {
      auditAttempted = true;
      const event = envelope(actor.silo, `decision-${requestId}`, 'decision.recorded', {
        requestId, route, outcome, reason, contextDigest, ...correlation, ...toolFacts,
        ...(callId ? { callId } : {}),
        ...(auditedContext ? { requesterId: auditedContext.requesterId, assistantId: auditedContext.assistantId } : {}),
        ...(permitId ? { permitId } : {}), ...(release ? { release } : {}),
      });
      if (approvalId) event.correlation.approval = approvalId;
      const command = { event, expectedSequence: 0, historyChecked: true as const };
      const result = await actor.store.append(command);
      if (result.status !== 'appended') {
        throw new Error('Decision audit unavailable');
      }
      return event.id;
    };
    /** Tie the organisation's decision to the request that obtained the reservation. */
    async function allowModel(reservation: string, originalRequestId: string) {
      requestId = originalRequestId;
      return audit('allow', 'model_allowed', reservation);
    }
    // Keep every decision outcome on the same audit and refusal path.
    // eslint-disable-next-line complexity
    void (async () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/personal-plan' && req.method === 'POST') {
        await personalPlanRoute(req, res, actor, identity, binding);
        return;
      }
      if (await internalRoutes(req, res, actor, identity, binding, providers,
        childStart, maintenancePrepare)) return;
      const memoryRoute = req.url === '/authorize/mcp/memory/server';
      const managedRoute = req.url === '/authorize/models/managed';
      const destination = decisionRoute(req.url, identity.chatGptGrants, confirmation);
      if (!destination || req.method !== 'POST') {
        res.writeHead(404);
        res.end();
        return;
      }
      const decisionDeadline = started + 2000;
      const checked = await credentials.check(req.headers, undefined, decisionDeadline);
      const callIdentity = decisionIdentity(checked);
      const { computer, turnToken } = callIdentity;
      stage = 'turn_claims';
      await checkNativeCall(actor.store, binding, computer, turnToken,
        checked.sequence, started, decisionDeadline);
      const managedTurn = requireManagedTurnClaims(checked.turn, managedRoute);
      // Read managed history before starting the short access check.
      const routineSession = turnToken.conversation.startsWith('routine-session-');
      const historyDeadline = decisionHistoryDeadline(
        managedRoute || memoryRoute, decisionDeadline, routineSession);
      stage = 'turn_history';
      const history = { deadline: historyDeadline, conversationHistory: identity.conversationHistory,
        personalReply: destination.kind === 'personal' ||
          (route === 'mcp' && turnToken.useChatGptPlan === true) };
      let activity = await decisionActivity(actor.store, actor.silo, computer.assistant,
        turnToken.conversation, turnToken.turn, history, managedTurn);
      stage = 'active_turn';
      requireManagedTurnClaims(checked.turn, !history.personalReply && activity.managedCallsEnabled);
      const conversation = activity.conversation;
      requireActiveConversationTurn(conversation, turnToken.turn);
      const turn = activeTurn(turnToken, activity.computer, checked.sequence);
      // Refuse shared tools before preparing any private Memory history or credentials.
      if (route === 'mcp') {
        requireSharedTurnTools(turnToken.sharingClass);
        activity = await personalToolActivity(callIdentity, activity, turn,
          identity.chatGptGrants, historyDeadline);
      }
      const admittedAt = queuedPosition(conversation, turn);
      const root = turnRootBinding(actor.state, turnToken.conversation, turnToken.turn);
      stage = 'grants';
      const grants = await modelGrantHistory(actor, turnToken.model, route, historyDeadline);
      const memoryClaims = { silo: actor.silo, requester: turnToken.requester,
        assistant: computer.assistant, computer: computer.computer, generation: computer.generation,
        conversation: turnToken.conversation, turn: turnToken.turn, thread: turnToken.thread };
      const routine = await prepareRoutineDispatch(actor, memoryClaims, conversation, turn);
      stage = 'memory';
      const memory = await prepareLoadedMemory(actor.store, binding, memoryClaims,
        conversation, performance.now() + 10_000);
      const raw = await readBody(req);
      let preparedPersonal: PersonalToolContext | undefined;
      if (route === 'mcp' && !memoryRoute) {
        const personalRequest = { assistantId: computer.assistant, url: req.url, body: raw,
          credentials: dispatchOptions?.credentialDispatch };
        preparedPersonal = await preparePersonalCall(actor.store, binding, turnToken, personalRequest);
      }
      const preparedMemory = await prepareMemoryDecision(memoryRoute, actor.store, binding,
        memoryClaims, raw, req.headers, requestId, dispatchOptions, identity);
      const { preparation, reads: memoryReads } = preparedMemory;
      const subjects = [`member-${turnToken.requester}`, `assistant-${computer.assistant}`];
      const historyPrepared = managedRoute || memory.loaded || routine !== undefined;
      const accessStarted = preparedPersonal ? actor.store.clock.now() :
        memoryAccessStarted(historyPrepared, started, preparation, actor.store.clock);
      stage = 'authority';
      const authority = await decisionAuthorityFence(actor.store, accessStarted,
        subjects, turnToken.requester, computer.assistant, grants);
      /** Recheck any routine before dispatch using the original access deadline. */
      async function confirmRoutine() {
        await routine?.confirm(authority.deadline);
      }
      let needsApproval = false;
      /** Check for a saved prohibition before checking the member's current permissions. */
      async function confirmAccess() {
        await confirmRoutine();
        await confirmDecisionAccess(activity, authority, needsApproval, true);
      }
      const snapshot = { include: authority.include, head: authority.head,
        deadline: authority.deadline };
      const access = Object.assign(confirmAccess, snapshot);
      const confirmLoadedMemory = memory.confirm.bind(undefined, access);
      const fresh = Object.assign(confirmLoadedMemory, snapshot);
      auditedContext = { requesterId: turnToken.requester, assistantId: computer.assistant };
      correlation = { conversationId: turnToken.conversation, turnId: turnToken.turn };
      contextDigest = digestContext([computer, turnToken]);
      stage = 'request';
      /** Check spending stops and sign the loaded memory before releasing the read permit. */
      async function memoryDecision() {
        if (!identity.memory) throw new Error('Memory signing unavailable');
        const memory = await prepareMemoryContext(actor.store, binding, memoryClaims, raw,
          req.headers, fresh.deadline, requestId, fresh.include, memoryReads);
        const policy = mcpSender.bindPolicy(memory.policy);
        contextDigest = memory.contextDigest;
        callId = memory.callId;
        const modelCall = { model: 'mcp-zero-cost', priceTableId, requestId,
          computerId: computer.computer, generation: computer.generation,
          assistantId: computer.assistant, requesterId: turnToken.requester,
          conversationId: turnToken.conversation, turnId: turnToken.turn, threadId: turnToken.thread,
          payingGroupId: z.string().min(1).parse(data(turn.event)['payingGroupId']), contextDigest };
        await actor.checkBudget(modelCall, fresh, admittedAt, root.rootId);
        const decisionId = await audit('allow', 'memory_read_allowed');
        const budget = { modelCall, decisionId, admittedAt, ...root, confirmRoutine };
        await fresh();
        const preparedPayload = { ...memory.payload, ...preparation };
        const memorySend = prepareMemorySend(preparedPayload, identity.memory.memoryContext);
        mcpSender.setPermit(res, 'allow', policy, raw, requestId, fresh,
          fresh.deadline, budget, memorySend);
        res.setHeader('x-request-id', requestId);
        res.end('{}');
      }
      stage = 'access_and_budget';
      if (req.url === '/authorize/mcp/memory/server') {
        await memoryDecision();
        return;
      }
      if (route === 'mcp') {
        const parsed = parseMcpCall(raw);
        callId = parsed.call.params._meta.callId;
        requireMcpThread(parsed.call, turnToken.thread);
        const match = /^\/authorize\/mcp\/([\w-]+)\/([\w-]+)$/u.exec(req.url ?? '');
        if (!match) throw new Error('Unknown MCP route');
        fresh.include(`mcp-${match[1]!}`);
        const reviewedPolicy = await mcpPolicy(
          actor.store, actor.silo, match[1]!, match[2]!, parsed, req.headers, fresh.deadline,
          mcpSender.acknowledged, preparedPersonal);
        const personalPolicy = await personalToolPolicy(actor, turnToken.requester, reviewedPolicy);
        const policy = mcpSender.bindPolicy(personalPolicy);
        const logicalRequestId = digestContext([actor.silo, turnToken.conversation,
          turnToken.turn, turnToken.thread, callId, match[1], match[2],
          policy.name, policy.args.canonical, policy.revision]);
        toolFacts = { logicalRequestId, serverId: match[1]!, toolName: policy.name };
        needsApproval = policy.outcome === 'ask';
        const contextAccess = { resourceType: 'mcp_server', resourceId: match[1]!,
          fresh, conversation, turn };
        const call = await decisionContext(actor, binding, callIdentity, contextAccess);
        contextDigest = digestContext([call.contextDigest, policy]);
        // Check stops before opening or consuming an approval. Zero-cost calls hold no money.
        const modelCall = { ...call, requestId, model: 'mcp-zero-cost' };
        await actor.checkBudget(modelCall, fresh, admittedAt, root.rootId);
        await fresh();
        const approvalBinding = {
          requesterId: turnToken.requester, assistantId: computer.assistant,
          conversationId: turnToken.conversation, turnId: turnToken.turn,
          serverId: match[1]!, connectionId: match[2]!,
        };
        const { outcome, reason, approvalId } = await approvalDecision(actor.store, actor.silo,
          approvalBinding, policy, actor.now, fresh, requestId, conversation);
        linkApprovalAttempt(toolFacts, approvalId);
        let release: Zod.infer<typeof toolCredentialReleaseSchema> | undefined;
        if (outcome === 'allow' && policy.personal) {
          const selected = policy.personal;
          const issuedAt = Date.now();
          release = {
            requestId, permitId: requestId, leaseId: randomUUID(), purpose: 'tool_call',
            userId: turnToken.requester, ownerId: turnToken.requester, ownerKind: 'personal',
            assistantId: computer.assistant, computerId: computer.computer,
            computerGeneration: computer.generation, conversationId: turnToken.conversation,
            turnId: turnToken.turn, threadId: turnToken.thread, serverId: match[1]!,
            connectionId: match[2]!, toolName: policy.name,
            argumentsDigest: digestContext(policy.args.canonical),
            profileId: selected.profileId, profileRevision: selected.profileRevision,
            selectionRevision: selected.selectionRevision, generation: selected.generation,
            policyRevision: selected.policyRevision, accountDigest: selected.accountDigest,
            scopeDigest: selected.scopeDigest, issuedAt,
            expiresAt: Math.min(issuedAt + 30_000, selected.expiresAt),
          };
        }
        const permitId = outcome === 'allow' && (approvalId || release)
          ? requestId : undefined;
        const decisionId = await audit(outcome, reason, permitId, approvalId, release);
        const budget = { modelCall, decisionId, admittedAt, ...root, confirmRoutine };
        const serverId = match[1]!;
        const toolRequest = { requesterId: turnToken.requester, assistantId: computer.assistant,
          conversationId: turnToken.conversation, serverId, conversationRows: conversation };
        let access = toolAccessWithinDeadline(actor.store, binding, toolRequest, fresh);
        if (policy.personal) {
          const personalRequest = { ...toolRequest, activity, needsApproval, memory };
          access = personalToolAccess(actor.store, binding, personalRequest);
        }
        await fresh();
        mcpSender.setPermit(res, outcome, policy, raw, requestId,
          access, policy.personal ? Infinity : fresh.deadline,
          budget, undefined, release);
        res.setHeader('x-request-id', requestId);
        markRefusedDecision(res, outcome === 'allow');
        res.writeHead(outcome === 'allow' ? 200 : 403); res.end(JSON.stringify({ reason, requestId, approvalId })); return;
      }
      const request = { raw, managedRoute, managedCallsEnabled: activity.managedCallsEnabled,
        fresh, conversation, turn, grants };
      const admission = await modelAdmission(actor, binding, callIdentity, request, confirmation);
      if (destination.kind === 'personal') {
        requireConnectedClient(req, res);
        return sendStandInReply(res, admission, destination.grants);
      }
      if (admission.payer !== 'organisation') throw new AuthorityRefused('Personal dispatch unavailable');
      const { call } = admission;
      contextDigest = call.contextDigest;
      const { credential, modelCall } = await modelPermission(
        call, requestId, turnToken, activity, fresh.deadline, providers);
      requireConnectedClient(req, res);
      const granted = await grantModelCall(actor, modelCall, raw,
        fresh, admittedAt, allowModel);
      await confirmRoutine();
      const reservation = granted.reservationId;
      requestId = granted.requestId;
      res.setHeader('x-request-id', requestId);
      if (credential !== undefined) res.setHeader('x-provider-key', credential);
      res.setHeader('x-reservation-id', reservation); res.end('{}');
    })().catch(async (error: unknown) => {
      if (refuseCallRetry(error, res, auditAttempted)) return;
      const capped = error instanceof BudgetRefused;
      const routineRefused = error instanceof RoutineDispatchRefused;
      const accessRefused = error instanceof AuthorityRefused;
      const reason = capped ? 'budget_exhausted' : privateDecisionReason(error);
      const elapsedMs = Math.round(performance.now() - started);
      const diagnostic = { requestId, route, stage, reason, elapsedMs };
      logger.warn(diagnostic, 'Gateway request refused');
      try {
        if (!auditAttempted) await audit('deny', capped ? 'budget_exhausted' : 'request_refused');
        else if (!capped && !(error instanceof LoadedMemoryRefused) && !routineRefused && !accessRefused) {
          res.writeHead(503);
          res.end('{"error":"Decision audit unavailable"}');
          return;
        }
      }
      catch {
        // Preserve confirmed access and routine refusals when their deny audit cannot be saved.
        if (!routineRefused && !accessRefused) {
          res.writeHead(503);
          res.end('{"error":"Decision audit unavailable"}');
          return;
        }
      }
      res.setHeader('x-request-id', requestId);
      if (respondDecisionUnavailable(res, error, requestId)) return;
      res.setHeader('x-opencrane-decision', 'refused');
      res.writeHead(capped ? 402 : 403);
      const refusal = decisionRefusalBody(error, requestId);
      res.end(JSON.stringify(refusal));
    });
  };
}

async function dispatchRequest(req: IncomingMessage, res: ServerResponse,
  dispatch: ReturnType<typeof mcpDispatch>) {
  try {
    const body = await readBody(req);
    await dispatch.handle(req, res, body);
  } catch (error) {
    res.setHeader('x-opencrane-decision', 'refused');
    res.writeHead(403);
    const refusal = error instanceof LoadedMemoryRefused ? { reason: error.message } : {};
    res.end(JSON.stringify(refusal));
  }
}

async function modelGrantHistory(actor: BudgetActor, model: string, route: string,
  deadline: number) {
  if (route !== 'model') return undefined;
  return readDecisionGrants(actor.store, actor.silo, model, deadline);
}

async function internalRoutes(
  req: IncomingMessage, res: ServerResponse, actor: BudgetActor,
  identity: { jwks: JSONWebKeySet; issuer: string }, binding: Binding,
  providers?: ProviderVerificationOptions, childStart?: ChildStartHandler,
  maintenancePrepare?: MaintenancePrepare,
) {
  if (req.url === '/jwks.json' && req.method === 'GET') { res.end(JSON.stringify(identity.jwks)); return true; }
  if (req.url === '/budgets' && req.method === 'POST') {
    try {
      const result = await configureBudget(actor, binding, identity, JSON.parse(await readBody(req)), req.headers.authorization);
      res.writeHead(result.status === 'appended' ? 200 : 409); res.end(JSON.stringify(result));
    } catch (error) {
      respondBudgetRefusal(res, error);
    }
    return true;
  }
  if (isProviderPath(req.url)) {
    return providerRoutes(req, res, actor, identity, binding, providers);
  }
  if (req.url === '/computer-lost' && req.method === 'POST') {
    const d = z.object({ subject: z.string().max(300), eventId: z.string().max(300) }).strict().parse(JSON.parse(await readBody(req)));
    await actor.computerLostRecorded(d.subject, d.eventId); res.end('{}'); return true;
  }
  if (req.url === '/settle' && req.method === 'POST') {
    const d = z.object({ permitId: id, eventId: z.string().max(300) }).strict().parse(JSON.parse(await readBody(req)));
    await actor.settleRecorded(d.permitId, d.eventId); res.end('{}'); return true;
  }
  return maintenanceOrChildRoute(req, res, actor.silo, identity,
    childStart, maintenancePrepare);
}

function isProviderPath(path: string | undefined) {
  if (!path) {
    return false;
  }
  const url = new URL(path, 'http://decision');
  return url.pathname === '/providers/verify' ||
    url.pathname.startsWith('/authorize/providers/');
}

const providerCommandHeader = z.string().max(8192);
const providerReservationHeader = z.uuid().optional();

/**
 * Check the caller’s signed permission before running a provider check or releasing a key for the
 * approved request.
 */
async function providerRoutes(req: IncomingMessage, res: ServerResponse, actor: BudgetActor,
  identity: { jwks: JSONWebKeySet; issuer: string }, binding: Binding,
  providers?: ProviderVerificationOptions) {
  try {
    const url = new URL(z.string().parse(req.url), 'http://decision');
    const path = url.pathname;
    if (!providers) {
      throw new Error('Provider verification unavailable');
    }
    if (path === '/providers/verify' && req.method !== 'POST') {
      throw new ProviderRefused();
    }
    const body = await readBody(req, path !== '/providers/verify');
    let raw: unknown;
    const providerToken = String(req.headers['x-provider-token'] ?? '');
    const authorization = req.headers.authorization ?? providerToken;
    if (path === '/providers/verify') {
      raw = JSON.parse(body);
    } else {
      const encoded = providerCommandHeader.parse(req.headers['x-provider-command']);
      raw = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    }
    const memberId = await verifyProviderCapability(identity, actor.silo, raw, authorization);
    if (path === '/providers/verify') {
      const receipt = await runProviderVerification(actor, binding, memberId, raw,
        authorization, providers);
      res.end(JSON.stringify(receipt));
    } else {
      const reservationId = providerReservationHeader.parse(req.headers['x-provider-reservation']);
      const key = await admitProviderVerification(actor, binding, memberId, raw, providers,
        path, body, reservationId);
      res.setHeader('x-provider-key', key);
      res.end('{}');
    }
  } catch (error) {
    let code = error instanceof BudgetRefused ? 402 : 503;
    if (error instanceof ProviderRefused) {
      code = 403;
    }
    if (error instanceof ProviderConflict) {
      code = 409;
    }
    if (error instanceof z.ZodError) {
      code = 400;
    }
    res.writeHead(code);
    const result = { status: 'refused',
      ...(error instanceof ProviderUnpriced ? { reason: 'unknown_price' } : {}) };
    res.end(JSON.stringify(result));
  }
  return true;
}

function markRefusedDecision(response: ServerResponse, allowed: boolean) {
  if (!allowed) response.setHeader('x-opencrane-decision', 'refused');
}
