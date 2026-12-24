import { ModelRequestRefused as RequestRefused } from '../budgets/state.ts';
import type { ChatGptGrants } from './chatgpt/link.ts';
import type { ChatGptPlanConfirmation } from './chatgpt/plan.ts';
import { responsesPath } from '../selection/routing.ts';
import { providerTurnBindingSchema } from '@opencrane/events';
import { z } from 'zod';
import type { CheckedDecisionCredentials } from '../decision-context.types.ts';

const id = z.string().regex(/^[\w-]+$/u).max(200);
const common = { silo: id, assistant: id, exp: z.int(), iat: z.int() };

export const legacyTurnSchema = z.object({
  ...common, typ: z.literal('turn'), conversation: id, turn: id, requester: id, thread: id,
  task: z.string().min(1), model: z.string().min(1), delegation: z.array(id).min(1).max(3),
  sharingClass: z.literal('shared_only').optional(),
  useChatGptPlan: z.literal(true).optional(),
  providerId: id.optional(), bindingSequence: z.int().positive().optional(),
  personalSelections: z.array(z.object({ serverId: id, profileId: id,
    selectionRevision: z.int().positive() })).max(20).optional(),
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
  if (enabled) return managedTurnSchema.parse(raw);
  return undefined;
}

/** Keep a managed provider token off the legacy route. */
export function requireModelRoute(turnToken: z.infer<typeof legacyTurnSchema>,
  managedRoute: boolean, enabled: boolean) {
  if (managedRoute) {
    if (!enabled) {
      throw new Error('Managed calls are not enabled');
    }
  } else if (turnToken.providerId !== undefined) {
    throw new RequestRefused('Managed provider calls are not available yet');
  }
}

/** Keep personal replies separate from the decisions that permit paid forwarding. */
export function decisionRoute(url: string | undefined, grants: ChatGptGrants | undefined,
  confirmation?: ChatGptPlanConfirmation) {
  if (url === responsesPath && grants) return { kind: 'personal' as const, grants };
  const model = url === '/authorize/models/managed' || url === '/authorize';
  if ((model && !confirmation) || url?.startsWith('/authorize/mcp/')) {
    return { kind: 'gateway' as const };
  }
  return undefined;
}
