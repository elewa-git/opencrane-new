import type { tokenIssuer } from '@opencrane/auth';
import type { Logger } from '@opencrane/observability';
import type { PersonalPlanOptions } from '../chatgpt/route.ts';
import type { McpDispatchOptions } from '../mcp-dispatch.ts';
import type { DecisionConversationReader } from './decision-conversation.ts';
import type { ChildStartHandler, MaintenancePrepare } from './decision-operations.types.ts';
import type { EgressServiceIdentity } from './egress-capability.ts';
import type { EgressRelayRegistry } from './egress-relay.ts';
import type { ProviderRouteOptions } from './providers/provider-routes.types.ts';
import type { ProviderVerificationOptions } from './providers/provider-verification.ts';

/** Use the same installation credentials and history reader throughout the decision. */
export type DecisionServiceIdentity = EgressServiceIdentity & PersonalPlanOptions & {
  conversationHistory: DecisionConversationReader;
  memory?: Pick<Awaited<ReturnType<typeof tokenIssuer>>, 'memoryContext'>;
};

/** Keep the installed tool routes and the optional background operations together. */
export type DispatchOptions = McpDispatchOptions & { childStart?: ChildStartHandler;
  maintenancePrepare?: MaintenancePrepare };

/** Supply only the services available to this listener and its private diagnostic log. */
export interface DecisionHandlerOptions {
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
