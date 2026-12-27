/** @file Assemble the public Fastify routes and manage the lifetime of their services. */

import { refuseRestoredWrite } from '@opencrane/admin-requests/restore';
import { personalOAuthCallbackPath } from '@opencrane/tools-accounts-oauth-settings/callback';
import type { OnboardingOptions } from './onboarding/options.types.ts';
import { registerOverviewRoutes } from './overview/routes.ts';
import { registerRoutineReads } from './routines/reads/routine-routes.ts';
import { registerTakeoverRoutes } from './computers/takeover-routes.ts';
import { registerChildRoutes } from './chat/children/child-routes.ts';
import { registerPublicationRoutes } from './chat/commands/publications.ts';
import { registerSurveyRoutes } from './onboarding/routes.ts';
import { registerAccountRoute } from './onboarding/account.ts';
import { registerRoleRoutes } from './members/directory/role-routes.ts';
import { registerInvitationEmail } from './members/invitations/invitation-email.ts';
import type { InvitationEmailOptions } from '@opencrane/people-invitations/access';
import { registerInvitations } from './members/invitations/invitation-routes.ts';
import { registerOwnershipRoutes } from './members/ownership-routes.ts';
import { registerMemberReads } from './members/directory/read-routes.ts';
import { chatGptCallbackPath, registerPersonalPlan } from './providers/personal-plan.ts';
import { registerProviderRoutes } from './providers/routes.ts';
import type { ProviderOptions } from './providers/routes.types.ts';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people-groups/options';
import { registerModelAccessRoutes } from '@opencrane/admin-permissions/settings';
import { registerCurrentEffects } from './models/spending/current-effects.ts';
import { registerSpendingEffects } from './models/spending/spending-effects.ts';
import { registerSpending } from './models/spending/spending.ts';
import { registerBudgetChoices } from './models/budget-choices.ts';
import { registerAssistantRoutes } from './assistants/routes.ts';
import { registerScreenshots } from './computers/screenshots.ts';
import { registerEffectRoutes } from './effects/routes.ts';
import { registerGroupRoutes } from './members/group-routes.ts';
import type {
  GroupOptions, PersonalKeyOptions, PersonalOAuthOptions,
} from '@opencrane/tools-accounts/options';
import { registerBootstrapRoutes } from './members/bootstrap.ts';
import { registerBudgetStopRoutes } from './chat/budgets/budget-stops.ts';
import { registerApprovalRoutes } from './chat/approvals/approvals.ts';
import type { LiveViewOptions } from '@opencrane/computers-viewing/options';
import { registerLiveView } from './computers/view.ts';
import { registerFileRoutes } from './files/routes.ts';
import type { FileOptions } from './files/routes.types.ts';
// Builds the Fastify instance. Kept separate from main.ts so tests can
// build a server without binding a real port.
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance,
  type FastifyRequest, type FastifyReply } from 'fastify';
import type { AuthConfig } from '@opencrane/auth/config';
import { shutdownTelemetry } from './telemetry/telemetry.ts';
import type { ReportFlushFailure } from './telemetry/telemetry.types.ts';
import type { LogDestination } from '@opencrane/observability/service-logger.types';
import { registerAuthRoutes, signOutPath } from './auth/routes.ts';
import { createServerLogger } from './runtime/logging.ts';
import { registerMemberRoutes, type MembershipOptions } from './members/routes.ts';
import { registerIntegrationRoutes, type IntegrationOptions } from './integrations/routes.ts';
import { registerMcpInstanceRoutes } from './integrations/instances/instance-routes.ts';
import type { McpInstanceOptions } from './integrations/instances/instance.types.ts';
import { accountMembership } from './runtime/account-settings.ts';
import { registerPersonalKeyRoutes } from './integrations/personal/personal-key-routes.ts';
import { registerPersonalOAuthRoutes } from './integrations/personal/personal-oauth-routes.ts';
import { registerConnectionProfileDisable } from './integrations/profiles/profile-disable-route.ts';
import { registerConnectionProfileRead } from './integrations/profiles/profile-routes.ts';
import { registerMcpInstanceWorkerRoutes } from './integrations/instances/instance-worker.ts';
import { registerComputerRoutes, type ComputerOptions } from './computers/routes.ts';

import { registerAuditRoutes, type AuditOptions } from './audit/routes.ts';
import { registerChatRoutes } from './chat/routes.ts';
import type { ChatOptions } from './chat/options.ts';
import { registerMemoryReads } from './memory/routes.ts';
import { registerMemoryMcp } from './memory/mcp.ts';
import { registerMemoryCommands } from './memory/commands-routes.ts';

/** Choose which areas Server offers. Leave one out if its services are missing. */
export interface BuildServerOptions {
  /** Where log lines go; defaults to stdout. A test passes an in-memory stream to read them back. */
  logDestination?: LogDestination;
  /** Accept invitations and the first owner's claim. */
  membership?: MembershipOptions;
  /** Read and change groups of members. */
  groups?: GroupOptions;
  /** Check membership and available sign-in methods without passing either credential store. */
  memberReads?: GroupOptions;
  /** Let the key form verify and stage a submitted key. */
  personalKeySettings?: PersonalKeyOptions;
  /** Give only the sign-in form the operations for a provider attempt. */
  personalOAuthSettings?: PersonalOAuthOptions;
  /** Send, list and manage invitations. */
  invitationEmail?: InvitationEmailOptions;
  /** Show and change who owns the organisation. */
  ownership?: GroupOptions;
  /** Manage the company's AI providers and members' own ChatGPT plans. */
  providers?: ProviderOptions;
  /** Manage which models people and groups may use. */
  modelAccess?: ModelAccessOptions;
  /** Serve saved Memory to members and to their assistants. */
  memory?: import('@opencrane/memory/access/types').MemoryOptions;
  /** Show history to admins and to the members of a chat. */
  audit?: AuditOptions;
  /** Serve chats, approvals, assistants and requests for desktop control. */
  chat?: ChatOptions;
  /** Refuse every change except sign-out while a restored installation is checked. */
  readOnly?: boolean;
  /** Accept requests for desktop control. Production always turns this off. */
  takeoverRequestsEnabled?: boolean;
  /** Save welcome answers and the persona a member approves. */
  onboarding?: OnboardingOptions;
  /** Accept uploads and screenshots, and serve permitted downloads. */
  files?: FileOptions;
  /** Manage tools, publication, spending limits and uncertain calls. */
  integrations?: IntegrationOptions;
  /** Show and stop hosted tool servers, and accept reports from their workers. */
  mcpInstances?: McpInstanceOptions;
  /** List the organisation's computers for owners and admins. */
  computers?: ComputerOptions;
  /** Show an assistant's desktop to members who may see it. */
  liveView?: LiveViewOptions;
  /** The process entrypoint owns bounded cleanup; embedded servers close telemetry here. */
  processOwnsTelemetry?: boolean;
}

const healthy = 'ok';

/** Tell the installation that the HTTP listener can serve requests. */
function health()
{
  return { status: healthy };
}

/** Register the public routes and shutdown hooks before the caller opens an HTTP listener. */
export function buildServer(authConfig: AuthConfig, options: BuildServerOptions = {}): FastifyInstance
{
  // Structured logging via @opencrane/observability: one JSON line per event
  // to stdout, secrets redacted and whole URL queries removed. LOG_LEVEL sets the level
  // (vitest.config.ts sets "silent"). Typed as FastifyBaseLogger so Fastify
  // infers its default generics, matching the plain `FastifyInstance` return.
  const logger: FastifyBaseLogger = createServerLogger(options.logDestination);
  // `request_id` is the name the observability library uses for the request
  // id everywhere else; without this Fastify would call the same value `reqId`.
  const app = Fastify({ loggerInstance: logger, logController: new LogController({ requestIdLogLabel: 'request_id' }) });

  configureServerLifecycle(app, options);

  app.get('/healthz', health);

  registerRoutes(app, authConfig, options);
  return app;
}

/** Wire the server’s route groups to the same authentication and deployment settings. */
export function registerRoutes(
  app: FastifyInstance, authConfig: AuthConfig, options: BuildServerOptions,
): void {
  // The auth routes log through app.log, the observability logger above, so
  // the callback URL's entire query is dropped from logs.
  registerAuthRoutes(app, authConfig, options.onboarding);
  registerMemberRoutes(app, authConfig, options.membership);
  registerGroupRoutes(app, authConfig, options.groups);
  const readers = options.memberReads;
  const membership = readers && accountMembership(readers);
  registerMemberReads(app, authConfig, readers);
  registerRoutineReads(app, authConfig, readers);
  registerConnectionProfileRead(app, authConfig, readers, options.integrations?.catalogue);
  registerPersonalKeyRoutes(app, authConfig, options.personalKeySettings ?? membership);
  registerPersonalOAuthRoutes(app, authConfig, options.personalOAuthSettings ?? membership);
  registerConnectionProfileDisable(app, authConfig, readers);
  registerRoleRoutes(app, authConfig, readers);
  registerInvitationEmail(app, authConfig, options.invitationEmail);
  registerInvitations(app, authConfig, options.invitationEmail);
  registerOwnershipRoutes(app, authConfig, options.ownership);
  registerProviderRoutes(app, authConfig, options.providers);
  registerPersonalPlan(app, authConfig, options.providers);
  registerOverviewRoutes(app, authConfig, readers, options.integrations,
    Boolean(options.audit));
  registerModelAccessRoutes(app, authConfig, options.modelAccess);
  registerMemoryReads(app, authConfig, options.memory);
  registerMemoryMcp(app, authConfig, options.memory);
  registerMemoryCommands(app, authConfig, options.memory);

  registerBootstrapRoutes(app, authConfig, options.membership);
  registerIntegrationRoutes(app, authConfig, options.integrations);
  registerBudgetChoices(app, authConfig, options.integrations);
  registerSpending(app, authConfig, options.integrations);
  registerSpendingEffects(app, authConfig, options.integrations);
  registerCurrentEffects(app, authConfig, options.integrations);
  registerMcpInstanceRoutes(app, authConfig, options.mcpInstances);
  if (options.mcpInstances) {
    const configured = options.mcpInstances;
    registerMcpInstanceWorkerRoutes(app, configured.store, configured.silo);
  }
  registerEffectRoutes(app, authConfig, options.integrations);
  registerComputerRoutes(app, authConfig, options.computers);
  registerChatRoutes(app, authConfig, options.chat);
  registerTakeoverRoutes(app, authConfig, options.chat, options.takeoverRequestsEnabled);
  registerPublicationRoutes(app, authConfig, options.chat);
  registerChildRoutes(app, authConfig, options.chat);
  registerSurveyRoutes(app, authConfig, options.onboarding);
  registerAccountRoute(app, authConfig, options.chat, options.onboarding);
  registerAssistantRoutes(app, authConfig, options.chat);
  registerAuditRoutes(app, authConfig, options.audit);
  registerLiveView(app, authConfig, options.liveView);

  registerApprovalRoutes(app, authConfig, options.chat, options.readOnly);
  registerBudgetStopRoutes(app, authConfig, options.chat);
  registerFileRoutes(app, authConfig, options.files);
  registerScreenshots(app, authConfig, options.files, options.liveView);
}

/** Keep requests for desktop control off until return and recovery are available. */
export function buildProductionServer(config: AuthConfig, options: BuildServerOptions) {
  const productionOptions = { ...options, takeoverRequestsEnabled: false };
  return buildServer(config, productionOptions);
}

/** Keep a restored server read-only, including OAuth callbacks, while allowing sign-out. */
async function holdRestoredWrites(request: FastifyRequest, reply: FastifyReply) {
  const path = request.url.split('?')[0];
  const signOut = path === signOutPath;
  const oauthCallback = request.routeOptions.url === personalOAuthCallbackPath ||
    request.routeOptions.url === chatGptCallbackPath;
  const writeMethod = request.method !== 'GET' && request.method !== 'HEAD';
  // Hold the provider callback too: its GET exchanges a code and saves an account.
  if (oauthCallback || (writeMethod && !signOut)) {
    return refuseRestoredWrite(reply);
  }
  return;
}

function configureServerLifecycle(app: FastifyInstance, options: BuildServerOptions) {
  if (options.readOnly) app.addHook('onRequest', holdRestoredWrites);
  if (options.processOwnsTelemetry) return;
  const close = shutdownServerTelemetry.bind(null, app);
  app.addHook('onClose', close);
}

/** Flush traces on close when the calling process leaves shutdown to Fastify. */
async function shutdownServerTelemetry(app: FastifyInstance)
{
  /** Log the checked cause and let the listener finish closing after a failed flush. */
  function failed(err: Parameters<ReportFlushFailure>[0])
  {
    app.log.error({ err }, 'telemetry shutdown failed');
  }
  await shutdownTelemetry(failed);
}
