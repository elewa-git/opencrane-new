/** @file Admit signed service commands on Agent Gateway without exposing a key or a tool route. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import { respondBudgetRefusal } from '@opencrane/budgets-choices/refusal';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { readBody } from '@opencrane/models-decision-request';
import { signedValue } from '@opencrane/models-decision-request/signed-value';
import { budgetCommandPath } from '@opencrane/protocol-models-budgets';
import { providerVerificationPath } from '@opencrane/protocol-models-verification/request';

import type { BudgetActor } from '../budgets/actor.ts';
import { configureBudget } from '../budgets/budget-config.ts';
import { personalPlanRoute } from '../chatgpt/route.ts';
import { personalPlanPath } from './chatgpt/personal-plan-path.ts';
import { childStartRoute } from './decision-child-start.ts';
import type { DecisionServiceIdentity } from './decision-listener.types.ts';
import type { CommandHandlers, DecisionIssuer } from './decision-operations.types.ts';
import { providerRoutes } from './providers/provider-routes.ts';
import type { ProviderVerificationOptions } from './providers/provider-routes.types.ts';

/** Check the original signed fields before the budget writer decides whether to append a change. */
export async function changeBudget(
  request: IncomingMessage, response: ServerResponse, actor: BudgetActor,
  identity: DecisionIssuer, binding: Binding,
): Promise<void>
{
  try
  {
    const body = await readBody(request);
    const raw = signedValue.parse(JSON.parse(body));
    const authorization = request.headers.authorization;
    const result = await configureBudget(actor, binding, identity, raw, authorization);
    response.writeHead(result.status === AppendStatus.Appended ? 200 : 409);
    response.end(JSON.stringify(result));
  }
  catch (cause)
  {
    // Zod errors can have their own prototype without extending Error.
    const failure = cause instanceof Error || cause instanceof z.ZodError
      ? cause
      : new Error('Budget change failed', { cause });
    respondBudgetRefusal(response, failure);
  }
}

/** Give each command only the operation it needs. Reject permission and dispatch paths here. */
export function gatewayCommands(
  actor: BudgetActor, identity: DecisionServiceIdentity, binding: Binding,
  providers: ProviderVerificationOptions | undefined, handlers: CommandHandlers = {},
)
{
  const options = { identity, binding, providers };
  const context = { silo: actor.silo, identity };

  /** Return a response only after the owner has finished checking the signed request. */
  async function receive(request: IncomingMessage, response: ServerResponse): Promise<void>
  {
    response.setHeader('content-type', 'application/json');
    if (request.url === providerVerificationPath)
    {
      await providerRoutes(request, response, actor, options);
      return;
    }
    if (request.method === 'POST')
    {
      if (request.url === budgetCommandPath)
      {
        if (handlers.budget)
          return handlers.budget(request, response);
        return changeBudget(request, response, actor, identity, binding);
      }
      if (request.url === personalPlanPath)
        return personalPlanRoute(request, response, actor, identity, binding);
      if (await childStartRoute(request, response, context, handlers.childStart))
        return;
    }
    response.writeHead(404);
    response.end();
  }

  return receive;
}
