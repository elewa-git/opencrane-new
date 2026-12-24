import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Binding } from '@opencrane/authz';
import type { JSONWebKeySet } from 'jose';
import { z } from 'zod';
import { BudgetRefused, type BudgetActor } from '../../budgets/actor.ts';
import { readBody } from '../decision-request-body.ts';
import { admitProviderVerification, runProviderVerification, verifyProviderCapability,
  type ProviderVerificationOptions } from './provider-verification.ts';
import { ProviderConflict, ProviderRefused, ProviderUnpriced } from '../../selection/providers/providers.ts';

const providerCommandHeader = z.string().max(8192);
const providerReservationHeader = z.uuid().optional();

/**
 * Check the caller’s signed permission before running a provider check or releasing a key for the
 * approved request.
 */
export async function providerRoutes(req: IncomingMessage, res: ServerResponse, actor: BudgetActor,
  identity: { jwks: JSONWebKeySet; issuer: string }, binding: Binding,
  providers?: ProviderVerificationOptions) {
  try {
    const url = new URL(z.string().parse(req.url), 'http://decision');
    const path = url.pathname;
    if (!providers) {
      throw new Error('Provider verification unavailable');
    }
    if (path === '/providers/verify' && req.method !== 'POST') {
      throw new ProviderRefused();
    }
    const body = await readBody(req, path !== '/providers/verify');
    let raw: unknown;
    const providerToken = String(req.headers['x-provider-token'] ?? '');
    const authorization = req.headers.authorization ?? providerToken;
    if (path === '/providers/verify') {
      raw = JSON.parse(body);
    } else {
      const encoded = providerCommandHeader.parse(req.headers['x-provider-command']);
      raw = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    }
    const memberId = await verifyProviderCapability(identity, actor.silo, raw, authorization);
    if (path === '/providers/verify') {
      const receipt = await runProviderVerification(actor, binding, memberId, raw,
        authorization, providers);
      res.end(JSON.stringify(receipt));
    } else {
      const reservationId = providerReservationHeader.parse(req.headers['x-provider-reservation']);
      const key = await admitProviderVerification(actor, binding, memberId, raw, providers,
        path, body, reservationId);
      res.setHeader('x-provider-key', key);
      res.end('{}');
    }
  } catch (error) {
    let code = error instanceof BudgetRefused ? 402 : 503;
    if (error instanceof ProviderRefused) {
      code = 403;
    }
    if (error instanceof ProviderConflict) {
      code = 409;
    }
    if (error instanceof z.ZodError) {
      code = 400;
    }
    res.writeHead(code);
    const result = { status: 'refused',
      ...(error instanceof ProviderUnpriced ? { reason: 'unknown_price' } : {}) };
    res.end(JSON.stringify(result));
  }
  return true;
}
