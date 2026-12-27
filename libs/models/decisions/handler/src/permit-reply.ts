/**
 * @file
 * Hand an approved call to the gateway and mark a refused one.
 *
 * The permit issuer is supplied by the app that owns the listener. Without it, Models refuses every
 * tool and Memory call.
 */
import type { ServerResponse } from 'node:http';

import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';
import type { ToolPermitIssuer } from '@opencrane/models-decisions-contracts';

import type { Services } from './pending-request.ts';

/**
 * Record tool and Memory calls under this name. They cost nothing but still obey spending stops.
 */
export const toolModel = 'mcp-zero-cost';

/** Hold the reviewed tool policy that this gateway's permit will enforce. */
export type BoundPolicy = ReturnType<ToolPermitIssuer['bindPolicy']>;

/** Never authorise a tool when there is no gateway to honour its permit. */
export function toolPermits(services: Services): ToolPermitIssuer
{
  if (!services.permits)
    throw new Error('Tool permits unavailable');
  return services.permits;
}

/** Keep the refusal header on denied and pending calls. */
export function markRefusedDecision(response: ServerResponse, allowed: boolean)
{
  if (!allowed)
    response.setHeader(DecisionRefusal.DecisionHeader, DecisionRefusal.Marker);
}
