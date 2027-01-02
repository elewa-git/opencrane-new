/** @file Authenticate provider checks and release a key only for the approved gateway request. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { z } from 'zod';

import { readBody } from '@opencrane/models-decision-request';
import { signedValue } from '@opencrane/models-decision-request/signed-value';
import { providerForbiddenReason } from '@opencrane/protocol-models-providers/refusals';
import { providerVerificationPath } from '@opencrane/protocol-models-verification/request';
import { VerificationStatus } from '@opencrane/protocol-models-verification/reply';

import type { BudgetActor } from '@opencrane/budgets-actor';
import { BudgetRefused } from '@opencrane/budgets-root/refusal';
import {
  ProviderConflict, ProviderRefused, ProviderUnpriced,
} from '@opencrane/models-providers-registry';
import { verifyProviderCapability } from './provider-permission.ts';
import type { ProviderRouteOptions } from './provider-routes.types.ts';
import { runProviderVerification } from './provider-verification.ts';
import { admitProviderVerification } from './provider-check-admission.procedure.ts';

const commandHeaderLimit = 8192;
const textField = z.string();
const identifier = z.uuid();
const providerCommandHeader = textField.max(commandHeaderLimit);
const providerReservationHeader = identifier.optional();
const missingToken = '';

/** Read the gateway's copy of the command without changing the content covered by its signature. */
function commandText(req: IncomingMessage, path: string, body: string)
{
  if (path === providerVerificationPath)
    return body;
  const encoded = providerCommandHeader.parse(req.headers['x-provider-command']);
  const bytes = Buffer.from(encoded, 'base64url');
  return bytes.toString('utf8');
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
    const location = textField.parse(req.url);
    const url = new URL(location, 'http://decision');
    const path = url.pathname;
    if (!providers)
      throw new Error('Provider verification unavailable');
    if (path === providerVerificationPath && req.method !== 'POST')
      throw new ProviderRefused();
    const body = await readBody(req, path !== providerVerificationPath);
    const providerToken = String(req.headers['x-provider-token'] ?? missingToken);
    const authorization = req.headers.authorization ?? providerToken;
    const text = commandText(req, path, body);
    const raw = signedValue.parse(JSON.parse(text));
    const memberId = await verifyProviderCapability(identity, actor.silo, raw, authorization);
    const command = { memberId, raw };
    if (path === providerVerificationPath)
    {
      const receipt = await runProviderVerification(actor, binding, command, authorization, providers);
      res.end(JSON.stringify(receipt));
    }
    else
    {
      const reservationId = providerReservationHeader.parse(req.headers['x-provider-reservation']);
      const request = { path, body, reservationId };
      const key = await admitProviderVerification(actor, binding, command, providers, request);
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
    const status = VerificationStatus.Refused;
    const result = error instanceof ProviderUnpriced
      ? { status, reason: providerForbiddenReason.UnknownPrice }
      : { status };
    res.end(JSON.stringify(result));
  }
  return true;
}
