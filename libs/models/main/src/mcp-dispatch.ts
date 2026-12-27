/** @file Use one permitted tool call and record whether it reached its destination. */

import { DecisionEventType, DecisionOutcome } from '@opencrane/events-decisions';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { isBuiltInMemory } from '@opencrane/tools-dispatch/memory';
import {
  remoteDispatchAdapter,
  ToolAdmissionEventType,
  ToolDispatchEvidence,
  ToolDispatchOutcome,
  toolDispatchStartId,
} from '@opencrane/events-tools-calls/dispatch';
import { memoryContextLifetimeMs } from '@opencrane/events/memory-recall';
import type {
  McpDispatchAttempt, McpDispatchOptions, McpPermitRequest, Permit,
  PersonalDispatchRequest, Route, ToolDispatchServices, ToolEventLog,
}
  from './mcp-dispatch.types.ts';
import { consumePermit, dispatchRemoteTarget, dispatchDigest as digest,
  requireFreshDispatch, toolDispatchPrefix, toolReceiver }
  from './mcp-dispatch-request.ts';
import {
  toolPermitHeader, toolRevisionHeader,
} from '@opencrane/tools-dispatch/route';
import { remoteEvidence } from '@opencrane/tools-dispatch/observation';
import { forwardRemote } from '@opencrane/tools-remote/exchange';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import type { ApprovedTool, RemoteExchange, RemoteObserver, RemoteTarget }
  from '@opencrane/tools-remote/exchange.types';
import { requireRemoteRevision } from '@opencrane/tools-remote/revision';
import { createLogger } from '@opencrane/observability';
import { forward } from '@opencrane/tools-local';
import { decisionFailureSchema, privateDecisionReason } from './admission/decision-refusal.ts';
import {
  DispatchStartReplyLost,
  recordAdapterObservation,
  recordToolObservation,
  requireNewStart,
} from './tool-dispatch.ts';
import { requireGatewayAcknowledgement, requireGatewayPosition } from './admission/gateway-admission.ts';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import { maximumReleaseLifetimeMs } from '@opencrane/events-tools-credentials/values';
import { requireOnlyAdmissions } from '@opencrane/authz-tools';
import { preparePersonalCredential }
  from './personal-mcp-dispatch.ts';
import { type BudgetActor } from './budgets/actor.ts';
import { envelope } from '@opencrane/event-store/model-event';

const personalUnavailable = 'Personal tool unavailable';

type Policy = McpPermitRequest['policy'];
/** Require a way to release the selected personal credential when a remote tool needs one. */
function remoteAccountAvailable(policy: Policy, hasCredentialDispatch: boolean) {
  if (policy.policy.accountMode === ToolAccountMode.None)
    return true;
  return policy.policy.accountMode === ToolAccountMode.Personal && Boolean(policy.personal) &&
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
  const builtInMemory = isBuiltInMemory(policy.policy);
  if (policy.serverKind === ToolServerSource.Hosted && !builtInMemory) {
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
  if (!policy.gatewayBinding || !policy.locator || policy.serverKind !== ToolServerSource.Remote ||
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
  if (isBuiltInMemory(policy.policy)) {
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

/** Identify the last step attempted without logging tool arguments or credentials. */
const DispatchStage = {
  /** Record the start of a call before opening the connection to the tool. */
  Start: 'dispatch_start',
  /** Check which personal credential the caller selected. */
  PrepareCredential: 'credential_preparation',
  /** Ask the budget writer to admit the call. */
  AdmitBudget: 'budget_admission',
  /** Check that no policy change took precedence over the call. */
  AdmitTool: 'mcp_admission',
  /** Check the current route and authority immediately before sending. */
  FinalAccess: 'final_access',
  /** Release the selected credential only for this admitted call. */
  ReleaseCredential: 'credential_release',
  /** Save proof that a refused call never reached its destination. */
  RefusalEvidence: 'refusal_evidence',
} as const;

/** Keep refusal logs limited to the private steps above. */
type DispatchStage = (typeof DispatchStage)[keyof typeof DispatchStage];

/** Group private refusal warnings under the same message for operators. */
const refusalMessage = 'MCP dispatch refused';

/** Report a missing record without disclosing why the write failed. */
const evidenceUnavailable = 'evidence_unavailable';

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
  function issue(approved: McpPermitRequest)
  {
    const {
      policy, body, requestId, confirmAccess, accessDeadline, budget, memory, release,
    } = approved;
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
  function setPermit(res: ServerResponse, outcome: Policy['outcome'], approved: McpPermitRequest)
  {
    if (outcome !== DecisionOutcome.Allow) {
      return;
    }
    const permit = issue(approved);
    res.setHeader(toolPermitHeader, permit);
  }

  /** Send only the approved body to the route that still matches the permit. */
  async function handle(req: IncomingMessage, res: ServerResponse, body: string)
  {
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
    const subject = `mcp-${route.serverId}`;
    const position = await store.head(subject, deadline);
    const approval = { silo, subject, position: permit.catalogueSequence };
    await requireOnlyAdmissions(store, approval, position, deadline);
    let memoryContext: string | undefined;
    if (permit.memory) {
      memoryContext = await permit.memory.sign(permit.memoryBinding, permit.expiresAt);
    }
    await options!.requireLeader();
    const personalRequest = { permit, target, body, res, deadline,
      dispatch: options?.credentialDispatch, network: options?.remoteNetwork ?? {} };
    const personal = personalDispatch(store, silo, personalRequest);
    if (personal)
      permit.prepareCredential = personal.prepare;
    const delivery = { request: req, response: res, permit, startedAt, deadline };
    const observe = await admitCall(delivery, route, position);
    if (personal) {
      try {
        await personal.send(observe!);
      }
      catch (error)
      {
        const failure = decisionFailureSchema.safeParse(error).data;
        await reportRefusal(delivery, observe, DispatchStage.ReleaseCredential, failure);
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
  async function admitCall(delivery: McpDispatchAttempt, route: Route, position: number)
  {
    const { request: req, response: res, permit, deadline } = delivery;
    const dispatch = { callId: permit.requestId, decisionId: permit.budget.decisionId,
      bodyDigest: permit.bodyDigest, modelCall: permit.budget.modelCall,
      ...(permit.budget.rootId === undefined ? {} : { rootId: permit.budget.rootId }) };
    /** Repeat the access, route and expiry checks after waiting for the budget writer. */
    async function confirmSend()
    {
      await permit.confirmAccess();
      await requireGatewayPosition(store, silo, permit.gatewayBinding,
        acknowledged, deadline);
      requireCurrentRoute(permit);
      requireFreshDispatch(req, res, permit);
    }
    let observe: RemoteObserver | undefined;
    let stage: DispatchStage = DispatchStage.Start;
    try {
      // Save the HTTPS start before budget admission, so an unsent refusal has exact proof.
      if (route.locator) {
        observe = await recordStarted(permit, deadline);
      }
      stage = DispatchStage.PrepareCredential;
      await permit.prepareCredential?.();
      stage = DispatchStage.AdmitBudget;
      const admissionDeadline = permit.release ? { queueDeadline: deadline } : deadline;
      await actor.admitDispatch(dispatch, confirmSend, permit.budget.admittedAt,
        undefined, admissionDeadline);
      stage = DispatchStage.AdmitTool;
      const admittedPosition = await admit(delivery, route, position);
      if (!route.locator && permit.gatewayBinding) {
        stage = DispatchStage.Start;
        await requirePublishedPositions(permit, admittedPosition, deadline);
        requireCurrentRoute(permit);
        requireFreshDispatch(req, res, permit);
        observe = await recordStarted(permit, deadline);
      }
      stage = DispatchStage.FinalAccess;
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
      await reportRefusal(delivery, observe, stage, failure);
      throw error;
    }
    return observe;
  }

  /** Record why the call stopped without disclosing its contents or masking the failure. */
  async function reportRefusal(delivery: McpDispatchAttempt, observe: RemoteObserver | undefined,
    stage: DispatchStage, error: Error | undefined)
  {
    const { permit, startedAt, deadline } = delivery;
    const diagnostic = { stage, reason: privateDecisionReason(error),
      elapsedMs: Math.ceil(performance.now() - startedAt),
      accessRemainingMs: Math.max(0, Math.floor(deadline - performance.now())) };
    logger.warn(diagnostic, refusalMessage);
    // A refusal before our own start must never close another caller's pending request.
    if (!observe && !(error instanceof DispatchStartReplyLost))
      return;
    try {
      await recordRefusedStart(permit, observe, startedAt);
    } catch {
      const evidence = {
        stage: DispatchStage.RefusalEvidence,
        reason: evidenceUnavailable,
        elapsedMs: Math.ceil(performance.now() - startedAt),
      };
      logger.warn(evidence, refusalMessage);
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
  async function admit(delivery: McpDispatchAttempt, route: Route, position: number)
  {
    const { request: req, response: res, permit, deadline } = delivery;
    const subject = `mcp-${route.serverId}`;
    const payload = { serverId: route.serverId, connectionId: route.connectionId,
      requestId: permit.requestId, toolName: permit.toolName,
      toolRevision: permit.toolRevision, schemaDigest: permit.schemaDigest,
      generation: route.generation! };
    const event = envelope(silo, subject, ToolAdmissionEventType.DispatchAdmitted, payload);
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
      if (result.status === AppendStatus.Appended)
        return result.sequence;
      if (result.status !== AppendStatus.Conflict || attempt === 2) {
        throw new Error('MCP admission refused');
      }
      const currentPosition = await store.head(subject, deadline);
      const saved = { silo, subject, position: expectedSequence };
      await requireOnlyAdmissions(store, saved, currentPosition, deadline);
      expectedSequence = currentPosition;
    }
    throw new Error('MCP admission refused');
  }

  const permits = { bindPolicy, setPermit, acknowledged };
  return { permits, receive: toolReceiver(handle) };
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
