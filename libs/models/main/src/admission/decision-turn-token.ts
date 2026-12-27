/** @file Match a private request to its route and check the signed turn claims. */
import { z } from 'zod';

import { providerTurnBindingSchema } from '@opencrane/events-models-providers/turn-binding';

import { ModelRequestRefused as RequestRefused } from '@opencrane/budgets-replay';
import type { CheckedDecisionCredentials } from '../decision-context.types.ts';
import { responsesPath } from '@opencrane/models-routing';
import type { ChatGptGrants } from '@opencrane/models-chatgpt-link/types';
import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';

const turnTokenLabel = 'turn';
const sharedTurnClass = 'shared_only';
const maximumIdLength = 200;
const maximumDelegationDepth = 3;
const maximumPersonalSelections = 20;
const identifierText = z.string();
const identifierCharacters = identifierText.regex(/^[\w-]+$/u);
const id = identifierCharacters.max(maximumIdLength);
const integer = z.int();
const revision = integer.positive();
const text = z.string();
const requiredText = text.min(1);
const delegation = z.array(id);
const delegationWithSender = delegation.min(1);
const personalSelection = z.object({ serverId: id, profileId: id, selectionRevision: revision });
const selections = z.array(personalSelection);
const boundedSelections = selections.max(maximumPersonalSelections);
const sharingClass = z.literal(sharedTurnClass);
const subscription = z.literal(true);

/** Accept the signed turn claims used before provider bindings became mandatory. */
export const legacyTurnSchema = z.object({
  silo: id,
  assistant: id,
  exp: z.int(),
  iat: z.int(),
  typ: z.literal(turnTokenLabel),
  conversation: id,
  turn: id,
  requester: id,
  thread: id,
  task: requiredText,
  model: requiredText,
  delegation: delegationWithSender.max(maximumDelegationDepth),
  sharingClass: sharingClass.optional(),
  useChatGptPlan: subscription.optional(),
  providerId: id.optional(),
  bindingSequence: revision.optional(),
  personalSelections: boundedSelections.optional(),
});

const managedTurnSchema = legacyTurnSchema.extend(providerTurnBindingSchema.shape);

/** Require a complete provider binding whenever either binding field is present. */
export function parseTurnToken(raw: CheckedDecisionCredentials['turn'])
{
  const token = legacyTurnSchema.parse(raw);
  if (token.providerId !== undefined || token.bindingSequence !== undefined) {
    return managedTurnSchema.parse(raw);
  }
  return token;
}

/** Validate managed provider claims only when managed calls are enabled. */
export function requireManagedTurnClaims(raw: CheckedDecisionCredentials['turn'], enabled: boolean)
{
  if (enabled)
    return managedTurnSchema.parse(raw);
  return undefined;
}

/** Keep a managed provider token off the legacy route. */
export function requireModelRoute(turnToken: z.infer<typeof legacyTurnSchema>,
  managedRoute: boolean, enabled: boolean)
{
  if (managedRoute) {
    if (!enabled) {
      throw new Error('Managed calls are not enabled');
    }
  } else if (turnToken.providerId !== undefined) {
    throw new RequestRefused('Managed provider calls are not available yet');
  }
}

/** Name the routes the private listener must recognise before checking a request. */
export const DecisionPath = {
  /** Check a model request made before managed providers were enabled. */
  Model: '/authorize',
  /** Require a managed provider binding for this model request. */
  Managed: '/authorize/models/managed',
  /** Check a tool server and its connection before creating a permit. */
  Tool: '/authorize/mcp/',
  /** Sign the result of a permitted Memory read. */
  Memory: '/authorize/mcp/memory/server',
} as const;

/** Use the raw tool path for both account preparation and the final permit check. */
export function toolPermissionTarget(url: string | undefined)
{
  const path = /^\/authorize\/mcp\/([\w-]+)\/([\w-]+)$/u;
  const match = url ? path.exec(url) : null;
  const serverId = match?.[1];
  const connectionId = match?.[2];
  if (!serverId || !connectionId)
    throw new Error('Unknown MCP route');

  return { serverId, connectionId };
}

/** Distinguish subscription replies from calls that the gateway forwards. */
export const DecisionDestination = {
  /** Reply using the member's subscription and saved grants. */
  Personal: 'personal',
  /** Require admission before the gateway can forward the call. */
  Gateway: 'gateway',
} as const;

/** Keep personal replies separate from the decisions that permit paid forwarding. */
export function decisionRoute(
  url: string | undefined, grants: ChatGptGrants | undefined,
  confirmation?: ChatGptPlanConfirmation,
)
{
  if (url === responsesPath && grants)
    return { kind: DecisionDestination.Personal, grants };
  const model = url === DecisionPath.Managed || url === DecisionPath.Model;
  if ((model && !confirmation) || url?.startsWith(DecisionPath.Tool))
    return { kind: DecisionDestination.Gateway };
  return undefined;
}
