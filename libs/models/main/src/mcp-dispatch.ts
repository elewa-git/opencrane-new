/** @file Use one permitted tool call and record whether it reached its destination. */

import { DecisionEventType } from '@opencrane/events-decisions';
import {
  remoteDispatchAdapter,
  ToolDispatchEvidence,
  ToolDispatchOutcome,
  toolDispatchStartId,
} from '@opencrane/events-tools-calls/dispatch';
import { memoryContextLifetimeMs } from '@opencrane/events/memory-recall';
import type {
  BudgetBinding, McpAccessCheck, McpDispatchOptions, MemorySend, Permit,
  PersonalDispatchRequest, Route, ToolDispatchServices, ToolEventLog,
}
  from './mcp-dispatch.types.ts';
import { consumePermit, dispatchRemoteTarget, dispatchDigest as digest,
  toolDispatchPrefix, toolReceiver }
  from './mcp-dispatch-request.ts';
import { toolGenerationHeader, toolRevisionHeader } from '@opencrane/tools-dispatch/route';
import { remoteEvidence } from '@opencrane/tools-dispatch/observation';
import { forwardRemote } from '@opencrane/tools-remote/exchange';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import type { ApprovedTool, RemoteExchange, RemoteObserver, RemoteTarget }
  from '@opencrane/tools-remote/exchange.types';
import { requireRemoteRevision } from '@opencrane/tools-remote/revision';
import { createLogger } from '@opencrane/observability';
import { toolCallMethod } from '@opencrane/protocol-tools-requests/call';
import { toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';
import { decisionFailureSchema, privateDecisionReason } from './admission/decision-refusal.ts';
import {
  DispatchStartReplyLost,
  recordAdapterObservation,
  recordToolObservation,
  requireNewStart,
} from './tool-dispatch.ts';
import { requireGatewayAcknowledgement, requireGatewayPosition } from './admission/gateway-admission.ts';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import { maximumReleaseLifetimeMs } from '@opencrane/events-tools-credentials/values';
import { requireOnlyAdmissions } from '@opencrane/authz/checks/mcp-position';
import { preparePersonalCredential }
  from './personal-mcp-dispatch.ts';
import type { mcpPolicy } from './mcp.ts';
import { type BudgetActor } from './budgets/actor.ts';
import { envelope } from '@opencrane/event-store/model-event';

const personalUnavailable = 'Personal tool unavailable';

type Policy = Awaited<ReturnType<typeof mcpPolicy>> & { dispatchBinding?: string };
/** Require a way to release the selected personal credential when a remote tool needs one. */
function remoteAccountAvailable(policy: Policy, hasCredentialDispatch: boolean) {
  if (policy.policy.accountMode === 'none') return true;
  return policy.policy.accountMode === 'personal' && Boolean(policy.personal) &&
    hasCredentialDispatch;
}

/** Reject a call if the release names a different account or selection revision. */
function requirePersonalRelease(policy: Policy,
  release: PersonalCredentialRelease | undefined) {
  if (!policy.personal) return;
  if (!release || release.profileId !== policy.personal.profileId ||
      release.generation !== policy.personal.generation ||
      release.selectionRevision !== policy.personal.selectionRevision) {
    throw new Error(personalUnavailable);
  }
}

/** Recognise the silo’s Memory tool so it can use its own lifetime and local route. */
function isBuiltInMemory(policy: Policy) {
  return policy.policy.serverId === 'memory' && policy.policy.connectionId === 'server';
}

/** Reject an unregistered destination or one that cannot verify the approved revision. */
function routeFor(serverId: string, connectionId: string,
  options: McpDispatchOptions | undefined) {
  /** Match both identifiers so two connections to the same server stay separate. */
  function matches(route: Route) {
    return route.serverId === serverId && route.connectionId === connectionId;
  }
  options?.requireCatalogue?.(serverId);
  const route = options?.routes.find(matches);
  if (!route?.generation || !route.revisionHeader) {
    throw new Error('MCP atomic revision contract unavailable');
  }
  return route;
}

/** Require a published route with a revision check before issuing a permit. */
function requireContract(policy: Policy, options: McpDispatchOptions | undefined): Route
{
  // Keep built-in memory on this path. Other hosted images still need image admission.
  const builtInMemory = isBuiltInMemory(policy);
  if (policy.serverKind === 'hosted' && !builtInMemory) {
    throw new Error('Hosted image admission unavailable');
  }
  /** Check whether this policy refers to a route in the installed catalogue. */
  function configured(route: Route) {
    return route.serverId === policy.policy.serverId &&
      route.connectionId === policy.policy.connectionId;
  }
  if (!policy.personal && (options?.routes.some(configured) || builtInMemory)) {
    return routeFor(policy.policy.serverId!, policy.policy.connectionId!, options);
  }
  if (!policy.gatewayBinding || !policy.locator || policy.serverKind !== 'remote' ||
      !remoteAccountAvailable(policy, Boolean(options?.credentialDispatch))) {
    throw new Error('Remote MCP unavailable');
  }
  if (!options?.requireCatalogue) {
    throw new Error('MCP catalogue watch unavailable');
  }
  options.requireCatalogue(policy.policy.serverId!);
  requireRemoteRevision(policy.policy.catalogue?.discoverResult);
  return { serverId: policy.policy.serverId!, connectionId: policy.policy.connectionId!,
    upstream: '', locator: policy.locator, generation: String(policy.gatewayBinding.generation),
    revisionHeader: toolRevisionHeader };
}

/** Limit each permit according to the tool and the credential it needs. */
function dispatchLifetimeMs(policy: Policy) {
  if (isBuiltInMemory(policy)) {
    return memoryContextLifetimeMs(policy.name);
  }
  if (policy.personal) {
    return maximumReleaseLifetimeMs;
  }
  return 2_000;
}

/** Give the tool listener one spending check without exposing the rest of the writer. */
export function toolDispatchServices(actor: BudgetActor): ToolDispatchServices
{
  const { store, silo } = actor;

  /** Use the same writer and queue that protect spending for the current leader. */
  function admitDispatch(...request: Parameters<ToolDispatchServices['admitDispatch']>)
  {
    return actor.admitDispatch(...request);
  }

  return { store, silo, admitDispatch };
}

/** Keep each single-use permit with the gateway that will consume it. */
export function mcpDispatch(actor: ToolDispatchServices, options?: McpDispatchOptions) {
  const { store, silo } = actor;
  const logger = createLogger('mcp-dispatch');
  const signingKey = randomBytes(32);
  const pending = new Map<string, Permit>();
  const consumer = { pending, silo };

  /** Read the generation that Gateway has confirmed it can serve. */
  function acknowledged() {
    return options?.acknowledged?.() ?? null;
  }

  /** Bind the route and personal selection before Approver checks the call. */
  function bindPolicy(policy: Policy) {
    const route = requireContract(policy, options);
    const dispatchBinding = digest(JSON.stringify([route, policy.personal]));
    return { ...policy, dispatchBinding };
  }

  /** Sign one request for the approved route and retain its unused permit in memory. */
  function issue(policy: Policy, body: string, requestId: string,
    confirmAccess: McpAccessCheck, accessDeadline: number, budget: BudgetBinding,
    memory?: MemorySend, release?: PersonalCredentialRelease) {
    const route = requireContract(policy, options);
    if (policy.gatewayBinding) {
      requireGatewayAcknowledgement(policy.gatewayBinding, acknowledged);
    }
    if (policy.dispatchBinding !== digest(JSON.stringify([route, policy.personal]))) {
      throw new Error('MCP backend changed during the decision');
    }
    requirePersonalRelease(policy, release);
    const lifetime = dispatchLifetimeMs(policy);
    const expiresAt = Math.min(Date.now() + lifetime, Date.parse(policy.policy.expiresAt!));
    for (const [token, permit] of pending) {
      if (permit.expiresAt <= Date.now()) pending.delete(token);
    }
    if (pending.size >= 1024 || expiresAt <= Date.now() || !policy.revision) {
      throw new Error('MCP dispatch unavailable');
    }
    const binding = { requestId, silo, route: { ...route },
      ...(policy.gatewayBinding ? { gatewayBinding: policy.gatewayBinding } : {}),
      policyRevision: policy.policy.policyRevision, catalogueSequence: policy.policy.sequence,
      reviewRevision: policy.policy.reviewRevision,
      schemaDigest: policy.schemaDigest,
      toolRevision: policy.revision, toolName: policy.name, bodyDigest: digest(body), expiresAt };
    const signedBinding = { ...binding, nonce: randomUUID() };
    const bindingBytes = Buffer.from(JSON.stringify(signedBinding));
    const encoded = bindingBytes.toString('base64url');
    const signatureHash = createHmac('sha256', signingKey);
    signatureHash.update(encoded);
    const signature = signatureHash.digest('base64url');
    const token = `${encoded}.${signature}`;
    // Keep permits only in this active process. A restart cannot revive an old call.
    const memoryBinding = { permitDigest: digest(token), backendGeneration: route.generation!,
      schemaDigest: binding.schemaDigest, policyRevision: binding.policyRevision };
    pending.set(token, { ...binding, confirmAccess, accessDeadline, memoryBinding, budget,
      ...(release ? { release } : {}),
      ...(memory ? { memory } : {}) });
    return token;
  }

  /** Attach a single-use permit only when the tool call was authorised. */
  function setPermit(res: ServerResponse, outcome: string, policy: Policy, body: string,
    requestId: string, confirmAccess: McpAccessCheck, accessDeadline: number,
    budget: BudgetBinding, memory?: MemorySend,
    release?: PersonalCredentialRelease) {
    if (outcome !== 'allow') {
      return;
    }
    const permit = issue(policy, body, requestId, confirmAccess, accessDeadline,
      budget, memory, release);
    res.setHeader('x-opencrane-mcp-permit', permit);
  }

  /** Send only the approved body to the route that still matches the permit. */
  async function handle(req: IncomingMessage, res: ServerResponse, body: string) {
    const startedAt = performance.now();
    const permit = consumePermit(req, body, consumer);
    const expectedPath = `${toolDispatchPrefix}${permit.route.serverId}/${permit.route.connectionId}`;
    if (req.url !== expectedPath) throw new Error('MCP dispatch route refused');
    const route = requireCurrentRoute(permit);
    const remaining = Math.max(0, permit.expiresAt - Date.now());
    const deadline = Math.min(performance.now() + remaining, permit.accessDeadline);
    // Prepare immutable history and receipts before entering the shared budget queue.
    await permit.confirmAccess.prepare?.(deadline);
    const target = await dispatchRemoteTarget(route, deadline, options?.remoteNetwork ?? {});
    await requireGatewayPosition(store, silo, permit.gatewayBinding,
      acknowledged, deadline);
    const position = await store.head(`mcp-${route.serverId}`, deadline);
    await requireOnlyAdmissions(store, silo, `mcp-${route.serverId}`,
      permit.catalogueSequence, position, deadline);
    let memoryContext: string | undefined;
    if (permit.memory) {
      memoryContext = await permit.memory.sign(permit.memoryBinding, permit.expiresAt);
    }
    await options!.requireLeader();
    const personalRequest = { permit, target, body, res, deadline,
      dispatch: options?.credentialDispatch, network: options?.remoteNetwork ?? {} };
    const personal = personalDispatch(store, silo, personalRequest);
    if (personal) permit.prepareCredential = personal.prepare;
    const observe = await admitCall(req, res, permit, route, position, deadline, startedAt);
    if (personal) {
      try {
        await personal.send(observe!);
      }
      catch (error)
      {
        const failure = decisionFailureSchema.safeParse(error).data;
        await reportRefusal(permit, observe, startedAt, 'credential_release', deadline, failure);
        throw error;
      }
      return;
    }
    if (target) {
      const call = remoteExchange(target, permit, body, personalRequest.network);
      await forwardRemote(call, res, observe!);
      return;
    }
    forward(route, permit, body, res, memoryContext);
  }

  /** Check spending and current access before the tool receives the request. */
  async function admitCall(req: IncomingMessage, res: ServerResponse, permit: Permit,
    route: Route, position: number, deadline: number, startedAt: number) {
    const dispatch = { callId: permit.requestId, decisionId: permit.budget.decisionId,
      bodyDigest: permit.bodyDigest, modelCall: permit.budget.modelCall,
      ...(permit.budget.rootId === undefined ? {} : { rootId: permit.budget.rootId }) };
    /** Repeat the access, route and expiry checks after waiting for the budget writer. */
    async function confirmSend() {
      await permit.confirmAccess();
      await requireGatewayPosition(store, silo, permit.gatewayBinding,
        acknowledged, deadline);
      requireCurrentRoute(permit);
      requireFreshDispatch(req, res, permit);
    }
    let observe: RemoteObserver | undefined;
    let stage = 'dispatch_start';
    try {
      // Save the HTTPS start before budget admission, so an unsent refusal has exact proof.
      if (route.locator) {
        observe = await recordStarted(permit, deadline);
      }
      stage = 'credential_preparation';
      await permit.prepareCredential?.();
      stage = 'budget_admission';
      const admissionDeadline = permit.release ? { queueDeadline: deadline } : deadline;
      await actor.admitDispatch(dispatch, confirmSend, permit.budget.admittedAt,
        undefined, admissionDeadline);
      stage = 'mcp_admission';
      const admittedPosition = await admit(req, res, permit, route, position, deadline);
      if (!route.locator && permit.gatewayBinding) {
        stage = 'dispatch_start';
        await requirePublishedPositions(permit, admittedPosition, deadline);
        requireCurrentRoute(permit);
        requireFreshDispatch(req, res, permit);
        observe = await recordStarted(permit, deadline);
      }
      stage = 'final_access';
      if (permit.gatewayBinding) {
        await permit.confirmAccess();
      }
      await requirePublishedPositions(permit, admittedPosition, deadline);
      await permit.budget.confirmTurnOrigin();
      // Allow this acknowledged generation if a replacement was saved after the last
      // gateway-position read: that replacement is not live yet. Refuse changes visible
      // at that read, then check local state and send without another read or a lock.
      requireCurrentRoute(permit);
      requireFreshDispatch(req, res, permit);
    }
    catch (error)
    {
      const failure = decisionFailureSchema.safeParse(error).data;
      await reportRefusal(permit, observe, startedAt, stage, deadline, failure);
      throw error;
    }
    return observe;
  }

  /** Record why the call stopped without disclosing its contents or masking the failure. */
  async function reportRefusal(permit: Permit, observe: RemoteObserver | undefined,
    startedAt: number, stage: string, deadline: number, error: Error | undefined)
  {
    const diagnostic = { stage, reason: privateDecisionReason(error),
      elapsedMs: Math.ceil(performance.now() - startedAt),
      accessRemainingMs: Math.max(0, Math.floor(deadline - performance.now())) };
    logger.warn(diagnostic, 'MCP dispatch refused');
    // A refusal before our own start must never close another caller's pending request.
    if (!observe && !(error instanceof DispatchStartReplyLost))
      return;
    try {
      await recordRefusedStart(permit, observe, startedAt);
    } catch {
      const evidence = { stage: 'refusal_evidence', reason: 'evidence_unavailable',
        elapsedMs: Math.ceil(performance.now() - startedAt) };
      logger.warn(evidence, 'MCP dispatch refused');
    }
  }

  /** Record proof that the gateway declined to send a call whose permit it already consumed. */
  async function recordRefusedStart(permit: Permit, observe: RemoteObserver | undefined,
    startedAt: number)
  {
    // Allow one second to save evidence only. This cannot extend permission to send.
    const deadline = performance.now() + 1000;
    if (permit.route.locator) {
      // Record proof only after a confirmed start and before opening any connection.
      if (observe) {
        await observe(ToolDispatchOutcome.NotDispatched, deadline);
      }
      return;
    }
    if (!permit.gatewayBinding) {
      return;
    }
    // Close the saved start before replying. No upstream connection has been opened.
    const observation = { id: permit.requestId, toolOutcome: ToolDispatchOutcome.NotDispatched,
      evidence: ToolDispatchEvidence.DispatchRefused, observedAt: new Date().toISOString(),
      durationMs: Math.ceil(performance.now() - startedAt) };
    await recordToolObservation(actor, observation, deadline);
  }

  /** Stop a send if Gateway or the tool policy changed during admission. */
  async function requirePublishedPositions(permit: Permit, admittedPosition: number,
    deadline: number) {
    if (!permit.gatewayBinding) {
      return;
    }
    await requireGatewayPosition(store, silo, permit.gatewayBinding,
      acknowledged, deadline);
    const currentPosition = await store.head(`mcp-${permit.route.serverId}`, deadline);
    if (currentPosition !== admittedPosition) {
      throw new Error('MCP policy changed');
    }
    // Catch a saved replacement while the MCP read waited, even with an unchanged member.
    await requireGatewayPosition(store, silo, permit.gatewayBinding,
      acknowledged, deadline);
  }

  /** Save the start before allowing the network adapter to send the request. */
  async function recordStarted(permit: Permit, deadline: number)
  {
    const binding = permit.gatewayBinding;
    if (!binding) {
      return;
    }
    const subject = `decision-${permit.requestId}`;
    const expectedSequence = await store.head(subject, deadline);
    // Keep any saved outcome last, including one written after a gateway timeout.
    const decision = await store.readEvent(expectedSequence, deadline);
    if (decision.event.id !== permit.budget.decisionId) {
      throw new Error('Tool dispatch decision changed');
    }
    const payload = { requestId: permit.requestId, serverId: permit.route.serverId,
      connectionId: permit.route.connectionId, generation: binding.generation,
      recordDigest: binding.recordDigest, reviewRevision: permit.reviewRevision,
      ...(permit.route.locator ? { adapter: remoteDispatchAdapter } : {}) };
    const eventId = toolDispatchStartId(permit.requestId);
    const event = envelope(silo, subject, DecisionEventType.ToolDispatchStarted, payload, eventId);
    // Consume once in this process. Never recover a failed save reply by sending later.
    const command = { event, expectedSequence, deadline, historyChecked: true as const };
    await requireNewStart(store, command);
    const startedAt = performance.now();
    const adapter = { silo: permit.silo, decisionId: permit.budget.decisionId,
      startId: event.id, connectionId: payload.connectionId, generation: payload.generation,
      recordDigest: payload.recordDigest, reviewRevision: payload.reviewRevision! };
    /** Bind the reported outcome to this exact decision, start and reviewed connection. */
    async function observe(
      outcome: Parameters<typeof remoteEvidence>[0],
      evidenceDeadline?: number,
    ): Promise<void>
    {
      const evidence = remoteEvidence(outcome);
      const observation = { id: permit.requestId, toolOutcome: outcome, evidence,
        observedAt: new Date().toISOString(),
        durationMs: Math.ceil(performance.now() - startedAt) } as const;
      await recordAdapterObservation(actor, adapter, observation, evidenceDeadline);
    }
    return observe;
  }

  /** Refuse a replaced route or a remote destination whose catalogue is no longer watched. */
  function requireCurrentRoute(permit: Permit) {
    if (permit.gatewayBinding) {
      requireGatewayAcknowledgement(permit.gatewayBinding, acknowledged);
    }
    if (permit.route.locator) {
      if (!options?.requireCatalogue) {
        throw new Error('MCP catalogue watch unavailable');
      }
      options.requireCatalogue(permit.route.serverId);
      return permit.route;
    }
    const currentRoute = routeFor(permit.route.serverId, permit.route.connectionId, options);
    if (JSON.stringify(currentRoute) !== JSON.stringify(permit.route)) {
      throw new Error('MCP backend changed');
    }
    return currentRoute;
  }

  /** Order a call against policy changes. Retry only past other admissions to this server. */
  async function admit(req: IncomingMessage, res: ServerResponse, permit: Permit,
    route: Route, position: number, deadline: number) {
    const subject = `mcp-${route.serverId}`;
    const payload = { serverId: route.serverId, connectionId: route.connectionId,
      requestId: permit.requestId, toolName: permit.toolName,
      toolRevision: permit.toolRevision, schemaDigest: permit.schemaDigest,
      generation: route.generation! };
    const event = envelope(silo, subject, 'mcp.dispatch_admitted', payload);
    let expectedSequence = position;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await permit.confirmAccess();
      await requireGatewayPosition(store, silo, permit.gatewayBinding,
        acknowledged, deadline);
      requireCurrentRoute(permit);
      requireFreshDispatch(req, res, permit);
      // Order admission with Block and quarantine writes on the same server stream.
      // Published calls also recheck this position after saving their start.
      const command = { event, expectedSequence, deadline, historyChecked: true as const };
      const result = await store.append(command);
      if (result.status === 'appended') return result.sequence;
      if (result.status !== 'conflict' || attempt === 2) {
        throw new Error('MCP admission refused');
      }
      const currentPosition = await store.head(subject, deadline);
      await requireOnlyAdmissions(store, silo, subject, expectedSequence,
        currentPosition, deadline);
      expectedSequence = currentPosition;
    }
    throw new Error('MCP admission refused');
  }

  const permits = { bindPolicy, setPermit, acknowledged };
  return { permits, receive: toolReceiver(handle) };
}

/** Refuse an expired permit or a client that disconnected before the send. */
function requireFreshDispatch(req: IncomingMessage, res: ServerResponse,
  permit: Permit) {
  if (permit.expiresAt <= Date.now() || performance.now() >= permit.accessDeadline ||
      req.socket.destroyed || res.destroyed) {
    throw new Error('MCP dispatch expired');
  }
}

/** Send a permitted request to its bound upstream once and stream the reply to the caller. */
function forward(route: Route, permit: Permit, body: string, res: ServerResponse,
  memoryContext?: string) {
  const destination = new URL(`http://${route.upstream}`);
  const method = permit.memory?.method ?? toolCallMethod;
  const toolName = method === toolCallMethod ? permit.toolName : '';
  const headers = { 'content-type': 'application/json', accept: 'application/json',
    'mcp-protocol-version': toolProtocolVersion, 'mcp-method': method,
    'mcp-name': toolName, 'x-request-id': permit.requestId,
    [toolRevisionHeader]: permit.schemaDigest,
    [toolGenerationHeader]: route.generation!,
    ...(memoryContext ? { 'x-memory-context': memoryContext } : {}) };
  const transport = { method: 'POST', headers };
  destination.pathname = `/mcp/${route.serverId}/${route.connectionId}`;
  /** Return the tool response without allowing it to set a Gateway decision header. */
  function receive(upstream: IncomingMessage) {
    const replyHeaders = { ...upstream.headers };
    delete replyHeaders['x-opencrane-decision'];
    res.writeHead(upstream.statusCode ?? 502, replyHeaders);
    upstream.on('error', failed);
    upstream.pipe(res);
  }
  // Require the backend to check both preconditions atomically before executing the tool.
  // Never follow a redirect or retry a call whose outcome may be unknown.
  const upstream = request(destination, transport, receive);
  /** Report a failed upstream once. Close a partial reply instead of sending new headers. */
  function failed() {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(504);
    res.end();
  }
  /** Close a stalled connection without repeating a call that may have reached the tool. */
  function timedOut() {
    upstream.destroy();
  }
  upstream.setTimeout(30_000, timedOut);
  upstream.on('error', failed);
  upstream.end(body);
}

/** Pass only the checked destination, request bytes and approved tool fields to the adapter. */
function remoteExchange(target: RemoteTarget, permit: ApprovedTool, raw: string,
  network: RemoteNetwork): RemoteExchange
{
  const { toolName, schemaDigest } = permit;
  return { target, raw, network, toolName, schemaDigest };
}

/** Let the broker release one key only after the matching request has been admitted. */
function personalDispatch(store: ToolEventLog['store'], silo: string,
  request: PersonalDispatchRequest)
{
  const { permit, target, dispatch, body, res, deadline, network } = request;
  const release = permit.release;
  if (!target || !release)
    return undefined;
  if (!dispatch)
    throw new Error(personalUnavailable);
  const call = remoteExchange(target, permit, body, network);
  const credentialDispatch = dispatch;
  const credentialRelease = release;
  let observer: RemoteObserver | undefined;
  let sendCredential: (() => Promise<void>) | undefined;

  /** Keep the released value out of the request object and all evidence callbacks. */
  async function sendAccess(material: string)
  {
    if (!observer)
      throw new Error(personalUnavailable);
    await forwardRemote(call, res, observer, material);
  }

  /** Prepare the release evidence before entering the shared budget queue. */
  async function prepare()
  {
    const credentialRequest = {
      decisionId: permit.budget.decisionId,
      release: credentialRelease,
      deadline,
      confirmAccess: permit.confirmAccess,
      sendAccess,
    };
    sendCredential = await preparePersonalCredential(store, silo, credentialDispatch, credentialRequest);
  }

  /** Bind the outcome recorder before the broker rechecks access and releases the credential. */
  async function send(observe: RemoteObserver)
  {
    if (!sendCredential)
      throw new Error(personalUnavailable);
    observer = observe;
    await sendCredential();
  }
  return { prepare, send };
}
