/** @file Describe the services a decision can use and the private address it exposes to Gateway. */

import type { tokenIssuer } from '@opencrane/auth';
import type { Logger } from '@opencrane/observability';

import type { PersonalPlanOptions } from '../chatgpt/route.ts';
import type { McpDispatchOptions } from '../mcp-dispatch.ts';
import type { toolRequests } from '../mcp-dispatch-request.ts';
import type { models } from '../selection/pricing.ts';
import type { DecisionConversationReader } from './decision-conversation.ts';
import type { ChildStartHandler, MaintenancePrepare } from './decision-operations.types.ts';
import type { EgressServiceIdentity } from './egress-capability.ts';
import type { EgressRelayRegistry } from './egress-relay.ts';
import type { ProviderRouteOptions } from './providers/provider-routes.types.ts';
import type { ProviderVerificationOptions } from './providers/provider-verification.ts';

/** Describe the private endpoint available after the operating system accepts the port. */
export interface DecisionListener
{
  /** Send authorised requests to this loopback address. */
  url: string;
  /** Supply the model prices used by the decision handler. */
  models: typeof models;
  /** Disconnect active requests and wait for the listener to stop. */
  close: () => Promise<void>;
}

/** Allow Approver to bind and issue a permit without giving it the operation that sends a call. */
export type ToolPermitIssuer = ReturnType<typeof toolRequests>['permits'];

/** Keep the tool receiver and its outstanding permits under the same gateway owner. */
export interface ToolListener
{
  /** Send authorised tool requests to this private address. */
  url: string;
  /** Supply only the permit operations to the permission handler. */
  permits: ToolPermitIssuer;
  /** Stop accepting calls and disconnect requests that have not finished. */
  close: () => Promise<void>;
}

/** Use the same installation credentials and history reader throughout the decision. */
export type DecisionServiceIdentity = EgressServiceIdentity & PersonalPlanOptions & {
  conversationHistory: DecisionConversationReader;
  memory?: Pick<Awaited<ReturnType<typeof tokenIssuer>>, 'memoryContext'>;
};

/** Keep the installed tool routes and the optional background operations together. */
export type DispatchOptions = McpDispatchOptions & { childStart?: ChildStartHandler;
  maintenancePrepare?: MaintenancePrepare };

/** Supply only the services available to this listener and its private diagnostic log. */
export interface DecisionHandlerOptions
{
  /** Issue a single-use permit when Agent Gateway has a receiver for it. */
  permits?: ToolPermitIssuer | undefined;
  providers?: ProviderVerificationOptions | undefined;
  dispatchOptions?: DispatchOptions | undefined;
  egress?: EgressRelayRegistry | undefined;
  logger: Pick<Logger, 'warn'>;
}

/** Limit private operations to the installation services configured for this listener. */
export interface InternalRouteOptions extends ProviderRouteOptions
{
  childStart: ChildStartHandler | undefined;
  maintenancePrepare: MaintenancePrepare | undefined;
}
