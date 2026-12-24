import type { IncomingMessage, ServerResponse } from 'node:http';
import { recordIdSchema } from '@opencrane/events';
import { z } from 'zod';
import { childStartRoute } from './decision-child-start.ts';
import type { ChildStartHandler, DecisionIssuer, MaintenancePrepare }
  from './decision-operations.types.ts';
import { readBody } from './decision-request-body.ts';

const preparation = z.strictObject({ scopeId: recordIdSchema, nightId: recordIdSchema });

/** Ask the worker to retry when the outcome of a saved night is uncertain. */
export async function maintenanceOrChildRoute(req: IncomingMessage, res: ServerResponse,
  silo: string, identity: DecisionIssuer,
  childStart?: ChildStartHandler, maintenancePrepare?: MaintenancePrepare) {
  if (req.url !== '/maintenance/prepare' || req.method !== 'POST') {
    return childStartRoute(req, res, silo, identity, childStart);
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
