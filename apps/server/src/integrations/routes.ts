/** @file Connect organisation settings to the services that manage tools and spending. */
import { sha256Hex } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { readIntegrationFacts } from './facts.ts';
import { readCompanyOptIn } from './company/company-opt-in-read.ts';
import { writeCompanyOptIn } from './company/company-opt-in-write.ts';
import { BudgetChoiceRefusal } from '@opencrane/protocol-models-budgets/choices';
import { budgetReply } from '@opencrane/budgets-commands';
import { budgetChange } from '@opencrane/budgets-ceilings/change';
import { readPublication, publicationChange } from '@opencrane/projections-tools-register/publication';
import { readHostedAdmission } from '@opencrane/tools-hosted-admission/reader';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  hostedCheckCommandSchema, missingHostedImage, requestHostedCheck,
} from '@opencrane/tools-hosted-admission/request';
import { hostedAdmissionSchema } from '@opencrane/protocol-tools-hosted';
import { registerHosted, hostedRegistrationChange }
  from '@opencrane/tools-hosted-registration/registration';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { activeMember, readActiveMember, GroupRefused } from '@opencrane/people-access/member-authority';
import { searchRegistry } from './registry-search.ts';
import { registerRemote, discoveryStatus, remoteReference }
  from '@opencrane/tools-catalogue/registration';
import { budgetCommandPath, budgetCommandSchema } from '@opencrane/protocol-models-budgets';
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import {
  publishToolPolicy,
  readToolModeChange,
  reviewToolPolicy,
  setToolPolicy,
  toolModeCommandSchema,
  toolPublicationCommandSchema,
  toolReviewCommandSchema,
} from '@opencrane/tools-review/policy';
import { taskRouting } from '@opencrane/models-routing';
import { readBudget } from '@opencrane/budgets-pages';
import { totals, budgetSummary } from '@opencrane/budgets-replay/totals';
import { models, priceTableId, shortContextTokens } from '@opencrane/models-pricing';
import type { Query } from '@opencrane/projections/db';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { tokenIssuer } from '@opencrane/auth-tokens';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { connectMcpCatalogue, connectMemberFeed } from '@opencrane/projections-database/postgres';
import {
  integrationAdminRequired,
  IntegrationRefusal,
  integrationRefused,
} from '@opencrane/protocol-tools-register';
import type { IntegrationsResponse } from '@opencrane/protocol-tools-register/types';
import { sessionFor } from '@opencrane/auth-sessions/request';

/** Supply the tool and spending records, and the services that check who may change them. */
export interface IntegrationOptions {
  /** Manage tools and spending only for this customer installation. */
  silo: string;
  /** Find the member who belongs to the signed-in identity. */
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
  /** List registered tool servers and the tools found on them. */
  catalogue: Pick<ReturnType<typeof connectMcpCatalogue>, 'rows' | 'tools'>;
  /** Save changes in the event log. Without it, changes are unavailable. */
  store?: EventStore;
  /** Check permissions here. Its silo must match this installation. */
  binding: Binding;
  /** Replace the system clock in tests. */
  now?: () => Date;
  /** Read model spending and publication status. Without it, those pages are unavailable. */
  modelDb?: Query;
  /** Leave budget changes disabled when the command port or signer is unavailable. */
  budget?: {
    /** Address the gateway that checks the signed change for this installation. */
    gatewayCommandUrl: string;
    /** Limit the signer to the budget operation. */
    tokens: Pick<Awaited<ReturnType<typeof tokenIssuer>>, 'budget'>;
  };
}

const registryPath = '/api/org/integrations/registry';
const budgetChangeParameters = z.object({
  commandId: recordIdSchema,
}).strict();

/** Attach organisation model and app settings to the shared access checks. */
export function registerIntegrationRoutes(app: FastifyInstance, config: AuthConfig, options?: IntegrationOptions): void {
  const authorisation = options && memberAuthorisation(options.binding);
  const now = options?.now ?? (() => new Date());
  const paths = [
    '/api/org/integrations', '/api/org/models', '/api/org/models/changes/:commandId',
    '/api/org/integrations/:serverId/tools', '/api/org/integrations/:serverId/review',
    '/api/org/integrations/:serverId/publication', '/api/org/integrations/:serverId/discovery',
    '/api/org/integrations/:serverId/admission', '/api/org/integrations/:serverId/checks',
    '/api/org/integrations/discovery', registryPath, '/api/org/integrations/changes/:commandId',
    '/api/org/integrations/:serverId/company-opt-in',
    '/api/org/integrations/:serverId/facts', '/api/org/integrations/:serverId/changes/:commandId',
  ];
  for (const path of paths) {
    const readOnly = path === registryPath || path.endsWith('/discovery') ||
      path.endsWith('/:commandId') || path.endsWith('/admission') || path.endsWith('/facts');
    let method: ('GET' | 'POST')[] = ['GET', 'POST'];
    if (readOnly) {
      method = ['GET'];
    }
    if (path.endsWith('/checks')) {
      method = ['POST'];
    }
    /** Verify the organisation session and required role before handling integration settings. */
    async function handleIntegration(request: FastifyRequest, reply: FastifyReply) {
      if (path === registryPath || path === '/api/org/models' || path.endsWith('/publication') ||
          path.endsWith('/:commandId') || path.endsWith('/facts')) {
        reply.header('cache-control', 'no-store');
      }
      const session = sessionFor(request, config, now());
      if (!session) {
        const missing = { status: integrationRefused, reason: IntegrationRefusal.no_session };
        return reply.code(401).send(missing);
      }
      if (!options || !authorisation || !config.expectedOrgId)
        return reply.code(503).send({ status: AppendStatus.Unavailable });
      if (!isOrganisationSession(config, session)
        || options.silo !== options.binding.silo) {
        const mismatch = { status: integrationRefused, reason: IntegrationRefusal.wrong_silo };
        return reply.code(403).send(mismatch);
      }
      try {
        const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
        if (!memberId) {
          return reply.code(403).send(integrationAdminRequired);
        }
        return await checkedIntegrationRequest(path, request, reply, config, options, memberId, now());
      } catch (error) {
        return routeError(request, reply, error);
      }
    }
    function privateReply(_request: FastifyRequest, reply: FastifyReply, done: () => void) {
      reply.header('cache-control', 'no-store');
      done();
    }
    function invalidCompanyRequest(error: Error & { statusCode?: number },
      _request: FastifyRequest, reply: FastifyReply): void {
      if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
        reply.code(400).send({ status: 'invalid_request' });
        return;
      }
      reply.code(503).send({ status: 'unavailable' });
    }
    if (path.endsWith('/company-opt-in')) {
      app.route({ method, url: path, handler: handleIntegration,
        bodyLimit: 4096, onRequest: privateReply, errorHandler: invalidCompanyRequest });
    } else {
      app.route({ method, url: path, handler: handleIntegration });
    }
  }
}

/** Route the signed-in member’s request to the checks for the selected integration action. */
async function checkedIntegrationRequest(path: string, request: FastifyRequest,
  reply: FastifyReply, config: AuthConfig, options: IntegrationOptions,
  memberId: string, now: Date) {
  if (path.endsWith('/company-opt-in')) {
    if (request.method === 'POST') {
      return writeCompanyOptIn(request, reply, config, options, memberId);
    }
    return readCompanyOptIn(request, reply, options, memberId);
  }
  if (path === '/api/org/integrations/:serverId/changes/:commandId') {
    const id = recordIdSchema;
    const parameters = z.strictObject({ serverId: id, commandId: id });
    const { serverId, commandId } = parameters.parse(request.params);
    z.strictObject({}).parse(request.query);
    if (!options.store) {
      return reply.code(503).send({ status: 'unavailable' });
    }
    const result = await readToolModeChange(options.store, options.binding, memberId,
      serverId, commandId);
    return reply.send(result);
  }
  if (path.endsWith('/facts')) {
    if (!options.store || !options.modelDb) {
      return reply.code(503).send({ status: 'unavailable' });
    }
    const sources = { ...options, store: options.store, db: options.modelDb };
    return readIntegrationFacts(request, reply, sources, memberId);
  }
  const authorisation = memberAuthorisation(options.binding);
  if (path === '/api/org/models/changes/:commandId') {
    const { commandId } = budgetChangeParameters.parse(request.params);
    if (!options.store) return reply.code(503).send({ status: 'unknown' });
    const result = await budgetChange(options.store, options.binding, memberId, commandId);
    return reply.send(result);
  }
  const permission = await authorisation.check(memberId, 'admin');
  if (permission.status === 'unavailable') return reply.code(503).send({ status: 'unavailable' });
  if (!permission.allowed) {
    return reply.code(403).send(integrationAdminRequired);
  }
  if (options.store) {
    if (request.method === 'GET') {
      await readActiveMember(options.store, options.binding, memberId, 'admin');
    } else {
      const authority = { requiredRole: 'admin' as const };
      await activeMember(options.store, options.binding, memberId, authority);
    }
  }
  return await authorisedRequest(path, request, reply, config, options, memberId, now);
}

/** Route an approved request to the catalogue, discovery, model or spending operation. */
async function authorisedRequest(path: string, request: FastifyRequest, reply: FastifyReply, config: AuthConfig, options: IntegrationOptions, memberId: string, now: Date) {
      if (path === registryPath) return searchRegistry(request, reply);
      if (isStatusRead(path, request.method)) {
        return integrationStatus(path, request, reply, options);
      }
      if (path.endsWith('/checks')) {
        return requestImageCheck(request, reply, config, options, memberId);
      }
      if (path.endsWith('/discovery')) {
        if (!options.store) return reply.code(503).send({ status: 'unavailable' });
        const { serverId } = path === '/api/org/integrations/discovery'
          ? remoteReference(options.silo, z.object({ locator: z.string().max(2048) }).parse(request.query).locator)
          : z.object({ serverId: recordIdSchema }).parse(request.params);
        const status = await discoveryStatus(options.store, options.silo, serverId);
        return reply.code(status ? 200 : 404).send(status ?? { status: 'not_found' });
      }
      if (path === '/api/org/integrations' && request.method === 'POST') {
        return registerIntegration(request, reply, config, options, memberId);
      }
      if (/\/(review|publication)$/u.test(path)) {
        return review(request, reply, config, options, memberId);
      }
      if (path.endsWith('/tools')) {
        return await tools(request, reply, config, options, memberId);
      }
      if (path === '/api/org/models') {
        if (request.method === 'POST') return await setBudget(request, reply, config, options, memberId);
        return readModelSpending(reply, options, now);
      }
      const response: IntegrationsResponse = { rows: await options.catalogue.rows(options.silo), loadedAt: now.toISOString() };
      return reply.send(response);
 }

async function readModelSpending(reply: FastifyReply, options: IntegrationOptions, now: Date) {
  if (!options.modelDb || !options.store) {
    return reply.code(503).send({ status: 'unavailable' });
  }
  const state = await readBudget(options.modelDb, options.silo, options.store);
  const budget = budgetSummary(state, now);
  const amounts = totals(state, now);
  const response = { models, taskRouting, priceTableId, shortContextTokens, ...amounts, budget };
  return reply.send(response);
}

function isStatusRead(path: string, method: string) {
  return method === 'GET' && (path.endsWith('/publication') || path.endsWith('/admission') ||
    path.endsWith('/:commandId'));
}

async function publicationStatus(request: FastifyRequest, reply: FastifyReply,
  options: IntegrationOptions) {
  const params = z.object({ serverId: recordIdSchema });
  const { serverId } = params.parse(request.params);
  if (!options.modelDb || !options.store) {
    return reply.send({ status: 'unknown', stage: 'read', reason: 'unavailable' });
  }
  return reply.send(await readPublication(options.modelDb, options.silo, serverId));
}

async function integrationStatus(path: string, request: FastifyRequest, reply: FastifyReply,
  options: IntegrationOptions) {
  if (path.endsWith('/publication')) return publicationStatus(request, reply, options);
  if (!options.store) return reply.code(503).send({ status: 'unavailable' });
  if (path.endsWith('/:commandId')) {
    const params = z.object({ commandId: recordIdSchema })
      .parse(request.params);
    let registration: Awaited<ReturnType<typeof hostedRegistrationChange>> | undefined;
    try {
      registration = await hostedRegistrationChange(options.store, options.silo, params.commandId);
    } catch {
      // A failed history read cannot confirm a registration, so check the saved publication too.
    }
    if (registration?.status === 'applied') return reply.send(registration);
    if (options.modelDb) {
      const status = await publicationChange(options.modelDb, options.silo, params.commandId);
      if (status) return reply.send(status);
    }
    if (registration) return reply.send(registration);
    return reply.send({ status: 'unknown', stage: 'read', reason: 'unavailable' });
  }
  const params = z.object({ serverId: recordIdSchema });
  const { serverId } = params.parse(request.params);
  const admission = await readHostedAdmission(options.store, options.silo, serverId);
  if (!admission) return reply.code(404).send({ status: 'not_found' });
  return reply.send(hostedAdmissionSchema.parse(admission));
}

/** Check the browser origin before registering a hosted or remote MCP server. */
async function registerIntegration(request: FastifyRequest, reply: FastifyReply,
  config: AuthConfig, options: IntegrationOptions, memberId: string) {
  if (request.headers.origin !== new URL(config.redirectUri).origin) {
    return reply.code(403).send({ status: integrationRefused });
  }
  if (!options.store) return reply.code(503).send({ status: 'unavailable' });
  const body = z.object({ kind: z.string().optional() }).parse(request.body);
  if (body.kind === 'hosted') {
    const result = await registerHosted(options.store, options.binding, memberId, request.body);
    let statusCode = 409;
    if (result.status === 'appended') {
      statusCode = 202;
    }
    if (result.status === 'unavailable') {
      statusCode = 503;
    }
    return reply.code(statusCode).send(result);
  }
  const result = await registerRemote(options.store, options.silo, memberId, request.body);
  return reply.code(202).send(result);
}

const toolParameters = z.object({ serverId: recordIdSchema });

/** Return the choices for this server or record a mode for the reviewed revision. */
async function tools(
  request: FastifyRequest,
  reply: FastifyReply,
  config: AuthConfig,
  options: IntegrationOptions,
  memberId: string,
)
{
  const { serverId } = toolParameters.parse(request.params);
  if (request.method === 'GET') {
    const catalogue = await options.catalogue.tools(options.silo, serverId);
    return reply.send(catalogue);
  }
  if (request.headers.origin !== new URL(config.redirectUri).origin)
    return reply.code(403).send({ status: integrationRefused });
  if (!options.store)
    return reply.code(503).send({ status: AppendStatus.Unavailable });
  const command = toolModeCommandSchema.parse(request.body);
  const result = await setToolPolicy(options.store, options.binding, memberId, serverId, command);
  if (result.status === AppendStatus.Appended && 'receipt' in result) {
    const policy = await readToolPolicy(options.store, options.silo, serverId);
    const response = { status: result.status, receipt: result.receipt, policy };
    return reply.send(response);
  }
  const statusCode = result.status === AppendStatus.Unavailable ? 503 : 409;
  const response = { status: result.status };
  return reply.code(statusCode).send(response);
}

/** Validate the command for the requested route before loading any tool history. */
async function review(
  request: FastifyRequest,
  reply: FastifyReply,
  config: AuthConfig,
  options: IntegrationOptions,
  memberId: string,
)
{
  if (request.method !== 'POST')
    return reply.code(405).send({ status: integrationRefused });
  if (request.headers.origin !== new URL(config.redirectUri).origin)
    return reply.code(403).send({ status: integrationRefused });
  if (!options.store)
    return reply.code(503).send({ status: AppendStatus.Unavailable });
  const { serverId } = toolParameters.parse(request.params);
  const { store, binding } = options;
  let result: Awaited<ReturnType<typeof reviewToolPolicy | typeof publishToolPolicy>>;
  if (request.routeOptions.url?.endsWith('/publication')) {
    const command = toolPublicationCommandSchema.parse(request.body);
    result = await publishToolPolicy(store, binding, memberId, serverId, command);
  } else {
    const command = toolReviewCommandSchema.parse(request.body);
    result = await reviewToolPolicy(store, binding, memberId, serverId, command);
  }
  let statusCode = 409;
  if (result.status === AppendStatus.Appended)
    statusCode = 200;
  if (result.status === AppendStatus.Unavailable)
    statusCode = 503;
  const appended = result.status === AppendStatus.Appended;
  const receipt = {
    status: result.status,
    ...(appended && 'sequence' in result ? { sequence: result.sequence } : {}),
    ...(appended && 'receipt' in result ? { receipt: result.receipt } : {}),
  };
  return reply.code(statusCode).send(receipt);
}

/** Report access and validation failures without returning the request or credentials. */
function routeError(request: FastifyRequest, reply: FastifyReply, error: unknown) {
  if (error instanceof AuthorityApplying) {
    return reply.code(503).send({ status: 'unavailable' });
  }
  if (error instanceof GroupRefused) {
    return reply.code(403).send({ status: integrationRefused });
  }
      if (error instanceof z.ZodError || error instanceof Error && error.message === 'invalid_endpoint') return reply.code(400).send({ status: 'invalid_request' });
      if (error instanceof Error && error.message === 'Access changed')
        return reply.code(403).send({ status: integrationRefused });
      request.log.error({ operation: 'mcp-catalogue.read' }, 'MCP catalogue unavailable');
      return reply.code(503).send({ status: 'unavailable' });
}

const budgetTimeoutMs = 5_000;

/** Send a signed budget change to Agent Gateway using the active member identity. */
async function setBudget(
  request: FastifyRequest, reply: FastifyReply, config: AuthConfig,
  options: IntegrationOptions, memberId: string,
)
{
  if (request.headers.origin !== new URL(config.redirectUri).origin)
  {
    reply.code(403);
    return reply.send({ status: BudgetChoiceRefusal.Refused });
  }
  const command = budgetCommandSchema.parse(request.body);
  if (!options.budget)
  {
    reply.code(503);
    return reply.send({ status: AppendStatus.Unavailable });
  }
  const body = JSON.stringify(command);
  const commandDigest = sha256Hex(body);
  const claims = { silo: options.silo, memberId, commandDigest };
  const token = await options.budget.tokens.budget(claims);
  const headers = { authorization: `Bearer ${token.value}`, 'content-type': 'application/json' };
  // Never let a redirect take the budget token and the change to another server.
  const budgetRequest: RequestInit = {
    method: 'POST', headers, body, redirect: 'manual',
    signal: AbortSignal.timeout(budgetTimeoutMs),
  };
  const target = options.budget.gatewayCommandUrl + budgetCommandPath;
  const response = await fetch(target, budgetRequest);
  const result = await budgetReply(response, command, memberId);
  reply.code(response.status);
  return reply.send(result);
}

/**
 * Check the browser origin and ask Catalogue to authorise a new scan for this member.
 * Return the saved request only when Catalogue confirms it. Keep failure details private.
 */
async function requestImageCheck(request: FastifyRequest, reply: FastifyReply,
  config: AuthConfig, options: IntegrationOptions, memberId: string)
{
  if (request.headers.origin !== new URL(config.redirectUri).origin) {
    return reply.code(403).send({ status: integrationRefused });
  }
  if (!options.store)
  {
    const unavailable = reply.code(503);
    return unavailable.send({ status: AppendStatus.Unavailable });
  }
  const params = z.object({ serverId: recordIdSchema });
  const { serverId } = params.parse(request.params);
  const command = hostedCheckCommandSchema.parse(request.body);
  const result = await requestHostedCheck(options.store, options.binding, memberId,
    serverId, command);
  let statusCode = 409;
  if (result.status === AppendStatus.Appended) {
    statusCode = 202;
  }
  if (result.status === missingHostedImage) {
    statusCode = 404;
  }
  if (result.status === AppendStatus.Unavailable) {
    statusCode = 503;
  }
  if (result.status !== AppendStatus.Appended) {
    return reply.code(statusCode).send({ status: result.status });
  }
  return reply.code(statusCode).send(result);
}
