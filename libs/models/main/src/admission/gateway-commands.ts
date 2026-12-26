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
import type {
  CommandHandlers, DecisionIssuer, GatewayCommandRoutes,
} from './decision-operations.types.ts';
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

/** Leave the writer, signing identity and provider settings with the owners of each operation. */
export function commandRoutes(
  actor: BudgetActor, identity: DecisionServiceIdentity, binding: Binding,
  providers: ProviderVerificationOptions | undefined, handlers: CommandHandlers = {},
): GatewayCommandRoutes
{
  const options = { identity, binding, providers };
  const context = { silo: actor.silo, identity };

  /** Restrict the shared provider handler to verification. Only Approver may release a key. */
  async function verifyProvider(request: IncomingMessage, response: ServerResponse)
  {
    if (request.url !== providerVerificationPath)
      return refuseRoute(response);
    await providerRoutes(request, response, actor, options);
  }

  /** Forward a configured command once. A lost reply must never cause a local write. */
  function budget(request: IncomingMessage, response: ServerResponse)
  {
    if (handlers.budget)
      return handlers.budget(request, response);
    return changeBudget(request, response, actor, identity, binding);
  }

  /** Only the account handler needs the member's plan credentials. */
  function personalPlan(request: IncomingMessage, response: ServerResponse)
  {
    return personalPlanRoute(request, response, actor, identity, binding);
  }

  /** Use the existing child request and the Computer's signed identity. */
  function childStart(request: IncomingMessage, response: ServerResponse)
  {
    return childStartRoute(request, response, context, handlers.childStart);
  }

  return { verifyProvider, budget, personalPlan, childStart };
}

/** Keep permission, key release and tool dispatch paths off the signed command port. */
function refuseRoute(response: ServerResponse)
{
  response.writeHead(404);
  response.end();
}

/** Give the Gateway only the operations that it can offer to signed callers. */
export function gatewayCommands(routes: GatewayCommandRoutes)
{
  /** Return a response only after the owner has finished checking the signed request. */
  async function receive(request: IncomingMessage, response: ServerResponse): Promise<void>
  {
    response.setHeader('content-type', 'application/json');
    if (request.url === providerVerificationPath)
      return routes.verifyProvider(request, response);
    if (request.method === 'POST')
    {
      if (request.url === budgetCommandPath)
        return routes.budget(request, response);
      if (request.url === personalPlanPath)
        return routes.personalPlan(request, response);
      if (await routes.childStart(request, response))
        return;
    }
    refuseRoute(response);
  }

  return receive;
}
