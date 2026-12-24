/** @file Connect model, tool and destination settings to the organisation routes. */

import { getDomains, saveDomains } from '../egress/domains.ts';
import { readToolAccess, readToolCandidates } from '../integrations/access-reads.ts';
import { writeToolAccess, readToolAccessChange } from '../integrations/access-changes.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, sessionFor, type AuthConfig } from '@opencrane/auth';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people';
import { grantStream } from '@opencrane/authz';
import { models, ProviderRefused, ProviderConflict } from '@opencrane/models';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people';
import { providerModelIdSchema } from '@opencrane/events';
import { modelAccessCandidatesQuerySchema,
  modelAccessCandidatesResponseSchema, modelAccessResponseSchema } from '@opencrane/protocol';
import { readModelAccessCandidates, readModelGrantRows } from '@opencrane/projections';
import { modelGrantRow as publicGrantRow, modelAccessCheckpoint as projectionCheckpoint,
  modelAccessProjectionStatus as projectionStatus } from '@opencrane/models';
import { z } from 'zod';
import { writeAccess, readChange } from './access-changes.ts';
import { ChangeUnknown, TargetConflict } from '@opencrane/models';
import type { PermissionOperation, PermissionOperations } from './access-routes.types.ts';

const parameters = z.object({ modelId: providerModelIdSchema }).strict();

/** Connect the settings routes to the operations that check permission and save changes. */
export function registerModelAccessRoutes(
  app: FastifyInstance,
  config: AuthConfig,
  options?: ModelAccessOptions,
): void
{
  const operations: PermissionOperations = {
    readAccess,
    readCandidates,
    writeAccess,
    readChange,
    readToolAccess,
    readToolCandidates,
    writeToolAccess,
    readToolAccessChange,
    getDomains,
    saveDomains,
  };
  registerPermissionRoutes(app, config, operations, options);
}

/** Apply the same session and organisation checks to model, tool and network settings. */
export function registerPermissionRoutes(
  app: FastifyInstance,
  config: AuthConfig,
  operations: PermissionOperations,
  options?: ModelAccessOptions,
): void
{
  const {
    readAccess,
    readCandidates,
    writeAccess,
    readChange,
    readToolAccess,
    readToolCandidates,
    writeToolAccess,
    readToolAccessChange,
    getDomains,
    saveDomains,
  } = operations;

  app.get('/api/org/models/:modelId/access', handleAccess);
  app.get('/api/org/models/:modelId/access/candidates', handleCandidates);
  app.post('/api/org/models/:modelId/access', { bodyLimit: 2048 }, handleWrite);
  app.get('/api/org/models/:modelId/access/changes/:commandId', handleChange);
  app.get('/api/org/egress/domains', handleDomainsRead);
  app.post('/api/org/egress/domains', { bodyLimit: 32768 }, handleDomainsWrite);
  app.get('/api/org/integrations/:serverId/access', handleToolAccess);
  app.get('/api/org/integrations/:serverId/access/candidates', handleToolCandidates);
  app.post('/api/org/integrations/:serverId/access/changes', { bodyLimit: 2048 }, handleToolWrite);
  app.get('/api/org/integrations/:serverId/access/changes/:commandId', handleToolChange);

  /** Show the tool grants after identifying the caller. */
  async function handleToolAccess(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, readToolAccess);
  }
  /** List possible tool grant recipients for this organisation. */
  async function handleToolCandidates(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, readToolCandidates);
  }

  /** Check the browser origin before passing on a tool grant change. */
  async function handleToolWrite(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, writeToolAccess);
  }
  /** Look up a previous change without submitting the grant again. */
  async function handleToolChange(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, readToolAccessChange);
  }

  /** Read the web destinations configured for this organisation. */
  async function handleDomainsRead(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, getDomains);
  }
  /** Check the browser origin before accepting changes to web access. */
  async function handleDomainsWrite(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, saveDomains);
  }

  /** Check the browser origin before passing on a model grant change. */
  async function handleWrite(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, writeAccess);
  }

  /** Look up a previous model grant change by its command id. */
  async function handleChange(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, readChange);
  }

  /** Show the model grants after identifying the caller. */
  async function handleAccess(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, readAccess);
  }

  /** List possible model grant recipients for this organisation. */
  async function handleCandidates(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, readCandidates);
  }

  /** Identify the member before using the requested settings and keep failures private. */
  async function handleRead(request: FastifyRequest, reply: FastifyReply,
    read: PermissionOperation) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) return reply.code(401).send({ status: 'refused' });
    if (!options) return reply.code(503).send({ status: 'unavailable' });
    if (!trustedRequest(request, config, options, session)) {
      return reply.code(403).send({ status: 'refused' });
    }
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) throw new ProviderRefused();
      return await read(request, reply, options, memberId);
    } catch (error) {
      let failure: Error | undefined;
      if (error instanceof Error || error instanceof z.ZodError)
        failure = error;
      const status = readErrorStatus(failure);
      return reply.code(status).send(readErrorBody(status, failure));
    }
  }
}

/** Require one organisation and silo. Accept changes only from the configured browser origin. */
function trustedRequest(request: FastifyRequest, config: AuthConfig, options: ModelAccessOptions,
  session: { sub: string; orgId: string }) {
  return isOrganisationSession(config, session) && options.silo === options.binding.silo &&
    (request.method !== 'POST' || request.headers.origin === new URL(config.redirectUri).origin);
}

/** Show current grants only after checking the member can manage model access. */
async function readAccess(request: FastifyRequest, reply: FastifyReply,
  options: ModelAccessOptions, memberId: string) {
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const { modelId } = parseInput(parameters.safeParse(request.params));
  const subject = grantStream('model', modelId);
  const expectedSequence = await options.store.head(subject);
  const position = await options.store.head();
  const checkpoint = await projectionCheckpoint(options.db);
  const grants = await readModelGrantRows(options.db, options.silo, modelId);
  const projection = projectionStatus(checkpoint, position);
  const grantRows: ReturnType<typeof publicGrantRow>[] = [];
  for (const row of grants.rows) {
    grantRows.push(publicGrantRow(row, checkpoint));
  }
  /** Exclude retired models even if their grants are still visible. */
  function supportsModel(model: (typeof models)[number]) {
    return model.id === modelId && !model.retired;
  }
  const supported = models.some(supportsModel);
  const response = modelAccessResponseSchema.parse({
    modelId,
    expectedSequence,
    loadedAt: new Date().toISOString(),
    // This route admits only Owners and Admins, so every successful response can manage grants.
    canManage: true,
    grants: grantRows,
    grantTotal: grants.total,
    explanations: { configuredUses: { status: 'not_available_yet' } },
    availability: {
      registrySupported: supported,
      selectedConnection: { status: 'not_available_yet' },
      enabledModel: { status: 'not_available_yet' },
      connection: { status: 'not_available_yet' },
      key: { status: 'not_available_yet' },
      verification: { status: 'not_available_yet' },
    },
    projection,
  });
  return reply.send(response);
}

/** Check admin access before listing people, groups or assistants for a grant. */
async function readCandidates(request: FastifyRequest, reply: FastifyReply,
  options: ModelAccessOptions, memberId: string) {
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  parseInput(parameters.safeParse(request.params));
  const query = parseInput(modelAccessCandidatesQuerySchema.safeParse(request.query));
  const position = await options.store.head();
  const checkpoint = await projectionCheckpoint(options.db);
  const candidates = await readModelAccessCandidates(options.db, options.silo,
    query.kind, query.after, query.limit);
  const hasMore = candidates.length > query.limit;
  const rows = hasMore ? candidates.slice(0, query.limit) : candidates;
  const next = hasMore ? rows.at(-1)?.id ?? null : null;
  const response = modelAccessCandidatesResponseSchema.parse({
    rows,
    next,
    loadedAt: new Date().toISOString(),
    projection: projectionStatus(checkpoint, position),
  });
  return reply.send(response);
}

/** Distinguish invalid input and refused changes from failures that need a later check. */
function readErrorStatus(error: Error | undefined) {
  if (error instanceof BadReadInput || error instanceof z.ZodError) return 400;
  if (error instanceof ProviderRefused || error instanceof MemberAccessRefused) return 403;
  if (error instanceof Error && ['Wrong silo', 'Authority changed'].includes(error.message)) {
    return 403;
  }
  if (error instanceof ProviderConflict || error instanceof TargetConflict) return 409;
  return 503;
}

/** Distinguish a malformed request from a failed settings lookup. */
export class BadReadInput extends Error
{
}

/** Report invalid request fields without passing private validation details to the caller. */
function parseInput<Value>(checked: z.ZodSafeParseResult<Value>): Value
{
  if (!checked.success)
    throw new BadReadInput();
  return checked.data;
}

/** Disclose a conflict reason only when the grant operation supplies one. */
function readErrorBody(status: number, error: Error | undefined) {
  if (error instanceof TargetConflict) return { status: 'refused' as const, reason: error.reason };
  if (error instanceof ChangeUnknown) return { status: 'unknown' as const };
  if (status === 503) return { status: 'unavailable' as const };
  return { status: 'refused' as const };
}
