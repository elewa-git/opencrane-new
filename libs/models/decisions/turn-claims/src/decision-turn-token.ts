/** @file Match a private request to its route and check the signed turn claims. */
import { z } from 'zod';

import { TokenType } from '@opencrane/auth-tokens';
import { providerTurnBindingSchema } from '@opencrane/events-models-providers/turn-binding';

import { ModelRequestRefused as RequestRefused } from '@opencrane/budgets-replay';
import { DecisionPath } from './decision-paths.model.ts';
import type { CheckedDecisionCredentials } from './decision-context.types.ts';
import { responsesPath } from '@opencrane/models-routing';
import type { ChatGptGrants } from '@opencrane/models-chatgpt-link/types';
import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';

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
  typ: z.literal(TokenType.Turn),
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

/** Reject malformed tool targets before the account or permit check runs. */
const unknownToolRoute = 'Unknown MCP route';

/** Use the raw tool path for both account preparation and the final permit check. */
export function toolPermissionTarget(url: string | undefined)
{
  if (!url?.startsWith(DecisionPath.Tool))
    throw new Error(unknownToolRoute);
  const target = url.slice(DecisionPath.Tool.length);
  const path = /^([\w-]+)\/([\w-]+)$/u;
  const match = path.exec(target);
  const serverId = match?.[1];
  const connectionId = match?.[2];
  if (!serverId || !connectionId)
    throw new Error(unknownToolRoute);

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
