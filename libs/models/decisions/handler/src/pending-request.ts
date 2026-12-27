/**
 * @file
 * Hold everything that belongs to one incoming request while it is being checked.
 *
 * Each request gets its own start time, audit record and progress marker. The refusal log uses the
 * marker to name the last check reached.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { computerCredentials } from '@opencrane/auth-computers/credentials';
import { tokenVerifier } from '@opencrane/auth-tokens';
import type { Binding } from '@opencrane/authz/client';
import { DecisionRoute } from '@opencrane/events-decisions';
import { DecisionAudit } from '@opencrane/models-decision-audit';
import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';
import type {
  DecisionHandlerOptions,
  DecisionServiceIdentity,
} from '@opencrane/models-decisions-contracts';
import { DecisionPath } from '@opencrane/models-decisions-turn-claims/token';
import { egressRequests } from '@opencrane/models-decisions-egress/capability';
import type { BudgetActor } from '@opencrane/budgets-actor';

/** Identify the last check reached without putting credentials or request bodies in the log. */
export const Stage = {
  /** Check the passes sent by the computer. */
  Credentials: 'credentials',
  /** Check what the turn pass allows and any delegated work. */
  Claims: 'turn_claims',
  /** Read the conversation and computer history. */
  History: 'turn_history',
  /** Check that the turn is still running on this computer. */
  ActiveTurn: 'active_turn',
  /** Read who may use the model. */
  Grants: 'grants',
  /** Prepare any notes that this turn has loaded or asks for. */
  Memory: 'memory',
  /** Start the short check of current access. */
  Authority: 'authority',
  /** Decide on the call and check its spending. */
  Access: 'access_and_budget',
} as const;

/** Name any one of these checks. */
type RequestStage = typeof Stage[keyof typeof Stage];

/** Hold the services shared by every request to one listener. */
export type Services = ReturnType<typeof decisionServices>;

/** Hold one request with its start time, audit record and progress. */
export type PendingRequest = ReturnType<typeof beginRequest>;

/** Share identity checks and the private routes across calls to this listener. */
export function decisionServices(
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
export function beginRequest(services: Services, req: IncomingMessage, res: ServerResponse)
{
  const { actor } = services;
  const started = actor.store.clock.now();
  const isTool = req.url?.startsWith(DecisionPath.Tool);
  const route = isTool ? DecisionRoute.Mcp : DecisionRoute.Model;
  const audit = new DecisionAudit(actor.store, actor.silo, route);
  const progress: { stage: RequestStage } = { stage: Stage.Credentials };
  return { services, req, res, started, route, audit, progress };
}
