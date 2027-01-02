/** @file Check each request against the active turn before granting a model or tool call. */
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';

import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import { TurnOriginRefused } from '@opencrane/authz-turns/origin';
import type { Binding } from '@opencrane/authz/client';
import { DecisionOutcome, DecisionRoute } from '@opencrane/events-decisions';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';

import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';
import type {
  DecisionHandlerOptions,
  DecisionServiceIdentity,
} from '@opencrane/models-decisions-contracts';
import { decisionFailureSchema, privateDecisionReason, decisionRefusalBody, respondDecisionUnavailable }
  from '@opencrane/models-decisions-refusals';
import { decisionRoute } from '@opencrane/models-decisions-turn-claims/token';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { BudgetRefused } from '@opencrane/budgets-root/refusal';
import { refuseCallRetry } from '@opencrane/models-decisions-retries';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { internalRoutes } from './decision-internal.ts';
import { Stage, beginRequest, decisionServices } from './pending-request.infra.ts';
import { verifyTurn } from './turn-verification.procedure-step.ts';
import { prepareCall } from './call-preparation.procedure-step.ts';
import { memoryDecision } from './memory-decision.procedure-step.ts';
import { toolDecision } from './tool-decision.procedure-step.ts';
import { modelDecision } from './model-decision.procedure-step.ts';
import type { PendingRequest } from './models/pending-request.model.ts';

const budgetExhausted = 'budget_exhausted';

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
