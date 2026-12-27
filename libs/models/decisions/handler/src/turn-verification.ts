/**
 * @file
 * Check who is asking and which turn they are in.
 *
 * This is the first step for every model, tool and Memory request. It loads long histories before
 * the short access check starts.
 */
import type { z } from 'zod';

import { isScheduledTurn } from '@opencrane/authz-turns/origin';
import { readDecisionGrants } from '@opencrane/authz-grants/decisions';
import {
  requireCurrentComputer,
  requireRecordedActiveTurn,
  requireSharedTurnTools,
} from '@opencrane/authz-turns/binding';
import { DecisionRoute } from '@opencrane/events-decisions';
import {
  type legacyTurnSchema,
  requireManagedTurnClaims,
  type decisionRoute,
  DecisionPath,
  DecisionDestination,
} from '@opencrane/models-decisions-turn-claims/token';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { turnRootBinding } from '@opencrane/budgets-root/allowance';
import {
  decisionActivity,
  decisionHistoryDeadline,
  requireActiveConversationTurn,
} from '@opencrane/models-decisions-activity';
import { queuedPosition } from '@opencrane/models-decisions-activity/queued-message';
import { decisionIdentity } from '@opencrane/models-decisions-model-admission/decision-identity';
import {
  personalToolActivity,
} from '@opencrane/models-decisions-model-admission/personal-tool-activity';
import { checkNativeCall } from '@opencrane/models-decisions-native-delegation';
import { prepareTurnAllocation } from '@opencrane/models-decisions-turn-claims/allocation';

import { type PendingRequest, Stage } from './pending-request.ts';

/** Give the credential and access checks two seconds from the start of the request. */
const decisionWindowMs = 2000;

/** Name where the request asked to go: a model, a tool or a personal plan. */
export type Destination = NonNullable<ReturnType<typeof decisionRoute>>;

/** Hold the turn, its history and its spending root after they have been checked. */
export type VerifiedTurn = Awaited<ReturnType<typeof verifyTurn>>;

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

/** Check the turn and its history before starting the short access check. */
export const verifyTurn = async (pending: PendingRequest, destination: Destination) =>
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

/** Only model calls need the model's grant history. */
async function modelGrantHistory(actor: BudgetActor, model: string, route: string,
  deadline: number)
{
  if (route !== DecisionRoute.Model)
    return undefined;
  return readDecisionGrants(actor.store, actor.silo, model, deadline);
}
