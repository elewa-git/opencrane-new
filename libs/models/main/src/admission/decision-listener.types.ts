/** @file Describe the services a decision can use and the private address it exposes to Gateway. */

import type { memoryPreparation } from '@opencrane/tools-dispatch/memory';
import type { tokenIssuer } from '@opencrane/auth/tokens';
import type { Logger } from '@opencrane/observability/service-logger.types';

import type { PersonalPlanOptions } from '../chatgpt/route.types.ts';
import type { ReadPersonalPreparation } from '../credential-release.types.ts';
import type { mcpDispatch } from '../mcp-dispatch.ts';
import type { McpDispatchOptions } from '../mcp-dispatch.types.ts';
import type { models } from '@opencrane/models-pricing';
import type { DecisionConversationReader } from './decision-conversation.ts';
import type { ChildStartHandler } from './decision-operations.types.ts';
import type { EgressServiceIdentity } from './egress-capability.ts';
import type { EgressRelayRegistry } from './egress-relay.ts';
import type { ProviderVerificationOptions } from './providers/provider-routes.types.ts';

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
export type ToolPermitIssuer = ReturnType<typeof mcpDispatch>['permits'] & {
  /** Bind only the preparatory request. This cannot execute a Memory tool. */
  preparationRoute: ReturnType<typeof memoryPreparation>;
};

/** Keep the tool receiver and its outstanding permits under the same gateway owner. */
export interface ToolListener
{
  /** Send authorised tool requests to this private address. */
  url: string;
  /** Supply only the permit operations to the permission handler. */
  permits: ToolPermitIssuer;
  /** Check a personal account before issuing a permit when Gateway supports it. */
  personalPreparation?: ReadPersonalPreparation | undefined;
  /** Stop accepting calls and disconnect requests that have not finished. */
  close: () => Promise<void>;
}

/** Use the same installation credentials and history reader throughout the decision. */
export type DecisionServiceIdentity = EgressServiceIdentity & PersonalPlanOptions & {
  conversationHistory: DecisionConversationReader;
  memory?: Pick<Awaited<ReturnType<typeof tokenIssuer>>, 'memoryContext'>;
};

/** Keep the installed tool routes and the optional background operations together. */
export type DispatchOptions = McpDispatchOptions & { childStart?: ChildStartHandler };

/** Supply only the services available to this listener and its private diagnostic log. */
export interface DecisionHandlerOptions
{
  /** Issue a single-use permit when Agent Gateway has a receiver for it. */
  permits?: ToolPermitIssuer | undefined;
  providers?: ProviderVerificationOptions | undefined;
  dispatchOptions?: DispatchOptions | undefined;
  /** Check sign-in metadata and request renewal without reading a tool credential. */
  personalPreparation?: ReadPersonalPreparation | undefined;
  egress?: EgressRelayRegistry | undefined;
  logger: Pick<Logger, 'warn'>;
}
