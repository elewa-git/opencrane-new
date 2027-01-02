/** @file Check browser identity and scope before passing a permission request to its operation. */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { ChangeUnknown, TargetConflict } from '@opencrane/models-access/errors';
import { ProviderConflict, ProviderRefused } from '@opencrane/models-providers-registry';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people-groups/options';
import type { PermissionOperation, PermissionOperations } from './permission-routes.types.ts';

/** Apply the same session and organisation checks to model, tool and network settings. */
export function registerPermissionRoutes(
  app: FastifyInstance,
  config: AuthConfig,
  operations: PermissionOperations,
  options?: ModelAccessOptions,
): void
{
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
    return handleRead(request, reply, operations.readToolAccess);
  }
  /** List possible tool grant recipients for this organisation. */
  async function handleToolCandidates(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.readToolCandidates);
  }

  /** Check the browser origin before passing on a tool grant change. */
  async function handleToolWrite(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.writeToolAccess);
  }
  /** Look up a previous change without submitting the grant again. */
  async function handleToolChange(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.readToolAccessChange);
  }

  /** Read the web destinations configured for this organisation. */
  async function handleDomainsRead(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.getDomains);
  }
  /** Check the browser origin before accepting changes to web access. */
  async function handleDomainsWrite(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.saveDomains);
  }

  /** Check the browser origin before passing on a model grant change. */
  async function handleWrite(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.writeAccess);
  }

  /** Look up a previous model grant change by its command id. */
  async function handleChange(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.readChange);
  }

  /** Show the model grants after identifying the caller. */
  async function handleAccess(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.readAccess);
  }

  /** List possible model grant recipients for this organisation. */
  async function handleCandidates(request: FastifyRequest, reply: FastifyReply) {
    return handleRead(request, reply, operations.readCandidates);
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

/** Disclose a conflict reason only when the grant operation supplies one. */
function readErrorBody(status: number, error: Error | undefined) {
  if (error instanceof TargetConflict) return { status: 'refused' as const, reason: error.reason };
  if (error instanceof ChangeUnknown) return { status: 'unknown' as const };
  if (status === 503) return { status: 'unavailable' as const };
  return { status: 'refused' as const };
}
