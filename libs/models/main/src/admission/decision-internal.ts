import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Binding } from '@opencrane/authz';
import { z } from 'zod';
import type { BudgetActor } from '../budgets/actor.ts';
import { configureBudget } from '../budgets/budget-config.ts';
import { respondBudgetRefusal } from '../budgets/budget-scope.ts';
import { LoadedMemoryRefused } from '../loaded-memory.ts';
import type { mcpDispatch } from '../mcp-dispatch.ts';
import { maintenanceOrChildRoute } from './decision-maintenance.ts';
import type { ChildStartHandler, DecisionIssuer, MaintenancePrepare }
  from './decision-operations.types.ts';
import { readBody } from './decision-request-body.ts';
import { legacyTurnSchema } from './decision-turn-token.ts';
import { providerRoutes, providerVerificationPath } from './providers/provider-routes.ts';
import type { ProviderVerificationOptions } from './providers/provider-verification.ts';

const id = legacyTurnSchema.shape.assistant;

/** Pass the exact tool request to the dispatcher and return only a safe refusal on failure. */
export async function dispatchRequest(req: IncomingMessage, res: ServerResponse,
  dispatch: ReturnType<typeof mcpDispatch>) {
  try {
    const body = await readBody(req);
    await dispatch.handle(req, res, body);
  } catch (error) {
    res.setHeader('x-opencrane-decision', 'refused');
    res.writeHead(403);
    const refusal = error instanceof LoadedMemoryRefused ? { reason: error.message } : {};
    res.end(JSON.stringify(refusal));
  }
}

/** Handle trusted service requests separately from an assistant's model or tool call. */
export async function internalRoutes(
  req: IncomingMessage, res: ServerResponse, actor: BudgetActor,
  identity: DecisionIssuer, binding: Binding,
  providers?: ProviderVerificationOptions, childStart?: ChildStartHandler,
  maintenancePrepare?: MaintenancePrepare,
) {
  if (req.url === '/jwks.json' && req.method === 'GET') { res.end(JSON.stringify(identity.jwks)); return true; }
  if (req.url === '/budgets' && req.method === 'POST') {
    try {
      const result = await configureBudget(actor, binding, identity, JSON.parse(await readBody(req)), req.headers.authorization);
      res.writeHead(result.status === 'appended' ? 200 : 409); res.end(JSON.stringify(result));
    } catch (error) {
      respondBudgetRefusal(res, error);
    }
    return true;
  }
  if (isProviderPath(req.url)) {
    const options = { identity, binding, providers };
    return providerRoutes(req, res, actor, options);
  }
  if (req.url === '/computer-lost' && req.method === 'POST') {
    const d = z.object({ subject: z.string().max(300), eventId: z.string().max(300) }).strict().parse(JSON.parse(await readBody(req)));
    await actor.computerLostRecorded(d.subject, d.eventId); res.end('{}'); return true;
  }
  if (req.url === '/settle' && req.method === 'POST') {
    const d = z.object({ permitId: id, eventId: z.string().max(300) }).strict().parse(JSON.parse(await readBody(req)));
    await actor.settleRecorded(d.permitId, d.eventId); res.end('{}'); return true;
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
