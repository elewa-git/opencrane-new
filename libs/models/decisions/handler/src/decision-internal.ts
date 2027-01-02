/** @file Publish the installation keys and check the gateway's final provider permission. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { BudgetActor } from '@opencrane/budgets-actor';
import { providerRoutes } from '@opencrane/models-providers-verification/routes';
import type { ProviderRouteOptions } from '@opencrane/models-providers-verification/routes.types';

const ApprovalPath = {
  /** Share only the public keys used to verify capabilities. */
  Keys: '/jwks.json',
  /** Check the exact provider operation before releasing a credential to the gateway. */
  Provider: '/authorize/providers/',
} as const;

/** Leave other agent requests to the turn checks. Never execute a service command on this port. */
export async function internalRoutes(
  request: IncomingMessage, response: ServerResponse, actor: BudgetActor,
  options: ProviderRouteOptions,
)
{
  if (request.url === ApprovalPath.Keys && request.method === 'GET')
  {
    response.end(JSON.stringify(options.identity.jwks));
    return true;
  }
  if (!request.url)
    return false;
  const url = new URL(request.url, 'http://decision');
  if (!url.pathname.startsWith(ApprovalPath.Provider))
    return false;
  return providerRoutes(request, response, actor, options);
}
