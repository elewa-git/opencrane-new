import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ProviderRouteOptions } from './provider-routes.types.ts';
import { z } from 'zod';
import { BudgetRefused, type BudgetActor } from '../../budgets/actor.ts';
import { readBody } from '../decision-request-body.ts';
import { admitProviderVerification, runProviderVerification, verifyProviderCapability }
  from './provider-verification.ts';
import { ProviderConflict, ProviderRefused, ProviderUnpriced } from '../../selection/providers/providers.ts';

/** Receive an administrator's signed request to check a connection. */
export const providerVerificationPath = '/providers/verify';

const providerCommandHeader = z.string().max(8192);
const providerReservationHeader = z.uuid().optional();

// JSON.parse checks the syntax. Keep objects and arrays exactly as parsed, including
// their key order. Only the authenticated command schema can interpret their fields.
const container = z.custom<object>(z.util.isObject);
const list = z.custom<object>(Array.isArray);
const overflow = z.literal([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]);
const signedValue = z.union([
  container, list, z.string(), z.number(), overflow, z.boolean(), z.null(),
]);

/** Read the gateway's copy of the command without changing the content covered by its signature. */
function commandText(req: IncomingMessage, path: string, body: string)
{
  if (path === providerVerificationPath)
    return body;
  const encoded = providerCommandHeader.parse(req.headers['x-provider-command']);
  return Buffer.from(encoded, 'base64url').toString('utf8');
}

/**
 * Check the caller’s signed permission before running a provider check or releasing a key for the
 * approved request.
 */
export async function providerRoutes(req: IncomingMessage, res: ServerResponse, actor: BudgetActor,
  options: ProviderRouteOptions)
{
  const { identity, binding, providers } = options;
  try
  {
    const url = new URL(z.string().parse(req.url), 'http://decision');
    const path = url.pathname;
    if (!providers)
      throw new Error('Provider verification unavailable');
    if (path === providerVerificationPath && req.method !== 'POST')
      throw new ProviderRefused();
    const body = await readBody(req, path !== providerVerificationPath);
    const providerToken = String(req.headers['x-provider-token'] ?? '');
    const authorization = req.headers.authorization ?? providerToken;
    const text = commandText(req, path, body);
    const raw = signedValue.parse(JSON.parse(text));
    const memberId = await verifyProviderCapability(identity, actor.silo, raw, authorization);
    if (path === providerVerificationPath)
    {
      const receipt = await runProviderVerification(actor, binding, memberId, raw,
        authorization, providers);
      res.end(JSON.stringify(receipt));
    }
    else
    {
      const reservationId = providerReservationHeader.parse(req.headers['x-provider-reservation']);
      const key = await admitProviderVerification(actor, binding, memberId, raw, providers,
        path, body, reservationId);
      res.setHeader('x-provider-key', key);
      res.end('{}');
    }
  }
  catch (error)
  {
    let code = error instanceof BudgetRefused ? 402 : 503;
    if (error instanceof ProviderRefused)
      code = 403;
    if (error instanceof ProviderConflict)
      code = 409;
    if (error instanceof z.ZodError)
      code = 400;
    res.writeHead(code);
    const result = { status: 'refused',
      ...(error instanceof ProviderUnpriced ? { reason: 'unknown_price' } : {}) };
    res.end(JSON.stringify(result));
  }
  return true;
}
