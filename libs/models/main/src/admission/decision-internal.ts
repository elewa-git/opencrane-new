/** @file Route signed service requests without sending model or tool traffic. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { BudgetActor } from '../budgets/actor.ts';
import { configureBudget } from '../budgets/budget-config.ts';
import { respondBudgetRefusal } from '@opencrane/budgets-choices/refusal';
import { maintenanceOrChildRoute } from './decision-maintenance.ts';
import type { InternalRouteOptions } from './decision-listener.types.ts';
import { readBody } from '@opencrane/models-decision-request';
import { signedValue } from '@opencrane/models-decision-request/signed-value';
import { providerRoutes, providerVerificationPath } from './providers/provider-routes.ts';

/** Handle trusted service requests separately from an assistant's model or tool call. */
export async function internalRoutes(
  req: IncomingMessage, res: ServerResponse, actor: BudgetActor,
  routes: InternalRouteOptions,
)
{
  const { identity, binding, providers, childStart, maintenancePrepare } = routes;
  if (req.url === '/jwks.json' && req.method === 'GET') { res.end(JSON.stringify(identity.jwks)); return true; }
  if (req.url === '/budgets' && req.method === 'POST')
  {
    try
    {
      const body = await readBody(req);
      const raw = signedValue.parse(JSON.parse(body));
      const result = await configureBudget(actor, binding, identity, raw, req.headers.authorization);
      res.writeHead(result.status === 'appended' ? 200 : 409);
      res.end(JSON.stringify(result));
    }
    catch (cause)
    {
      // A Zod validation error can have its own prototype without extending Error.
      const failure: Error = cause instanceof Error || cause instanceof z.ZodError
        ? cause
        : new Error('Budget change failed', { cause });
      respondBudgetRefusal(res, failure);
    }
    return true;
  }
  if (isProviderPath(req.url)) {
    const options = { identity, binding, providers };
    return providerRoutes(req, res, actor, options);
  }
  const context = { silo: actor.silo, identity };
  return maintenanceOrChildRoute(req, res, context, childStart, maintenancePrepare);
}

/** Match both provider checks by their path, including a request with a query string. */
function isProviderPath(path: string | undefined) {
  if (!path) {
    return false;
  }
  const url = new URL(path, 'http://decision');
  return url.pathname === providerVerificationPath ||
    url.pathname.startsWith('/authorize/providers/');
}
