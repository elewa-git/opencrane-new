import type { IncomingMessage, ServerResponse } from 'node:http';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { childStartRoute } from './decision-child-start.ts';
import type { ChildStartHandler, DecisionRouteContext, MaintenancePrepare }
  from './decision-operations.types.ts';
import { readBody } from '@opencrane/models-decision-request';

const preparation = z.strictObject({ scopeId: recordIdSchema, nightId: recordIdSchema });

/** Ask the worker to retry when the outcome of a saved night is uncertain. */
export async function maintenanceOrChildRoute(req: IncomingMessage, res: ServerResponse,
  context: DecisionRouteContext, childStart?: ChildStartHandler,
  maintenancePrepare?: MaintenancePrepare)
{
  if (req.url !== '/maintenance/prepare' || req.method !== 'POST') {
    return childStartRoute(req, res, context, childStart);
  }
  try {
    if (!maintenancePrepare) throw new Error('Preparation unavailable');
    const input = preparation.parse(JSON.parse(await readBody(req)));
    const result = await maintenancePrepare(input.scopeId, input.nightId);
    res.writeHead(result.outcome === 'unknown' ? 503 : 200);
    res.end('{}');
  } catch {
    res.writeHead(503);
    res.end('{}');
  }
  return true;
}
