/** @file Serve role changes, reviewed removals and the receipts for either command. */
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { MemberRefusal } from '@opencrane/events-people-membership/records';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { removalCommand, removalStatus } from '@opencrane/people/removal';
import { RemovalConflict } from '@opencrane/people/removal-review';
import { roleCommand, roleStatus, roleParams, RoleConflict } from '@opencrane/people/roles';
import { MemberChangeResult } from '@opencrane/protocol-people-members';

import { memberBodyLimitBytes, memberRefused, memberUnavailable } from '../shared/member-http.ts';

const commandReference = z.string();

/** Let each command validate the decoded body before it checks access. */
type MemberChangeRoute = {
  /** Fastify leaves the body absent on receipt requests. */
  Body: z.core.util.JSONType | undefined;
};

/** Register changes to one member and the route that reads that member’s receipts. */
export function registerRoleRoutes(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  const routeOptions = { bodyLimit: memberBodyLimitBytes, errorHandler: invalidBody };
  app.post<MemberChangeRoute>('/api/members/:memberId/role', routeOptions, handler);
  app.post<MemberChangeRoute>('/api/members/:memberId/remove', routeOptions, handler);
  app.get<MemberChangeRoute>('/api/members/:memberId/changes/:commandId', handler);
  /** Identify the actor before delegating a change or reading its saved result. */
  async function handler(request: FastifyRequest<MemberChangeRoute>, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
      return memberRefused(reply, 401);
    if (!trustedRequest(request, config, session)) {
      return memberRefused(reply, 403);
    }
    if (!options)
      return memberUnavailable(reply);
    try {
      if (options.silo !== options.binding.silo)
        throw new MemberAccessRefused('Wrong silo');
      const actor = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!actor)
        throw new MemberAccessRefused('Active membership required');
      const params = roleParams.parse(request.params);
      let result: Awaited<ReturnType<typeof removalCommand | typeof removalStatus
        | typeof roleCommand | typeof roleStatus>>;
      if (request.method === 'POST') {
        if (request.routeOptions.url?.endsWith('/remove')) {
          result = await removalCommand(options, actor, params.memberId, request.body);
        } else {
          result = await roleCommand(options, actor, params.memberId, request.body);
        }
      } else {
        const commandId = commandReference.parse(params.commandId);
        result = await savedChange(options, actor, params.memberId, commandId);
      }
      const code = result.status === MemberChangeResult.NotFound ? 404 : 200;
      reply.code(code);
      return reply.send(result);
    } catch (error) {
      if (error instanceof z.ZodError)
        return memberRefused(reply, 400);
      if (error instanceof MemberAccessRefused)
        return memberRefused(reply, 403);
      const reason = error instanceof Error ? conflictReason(error) : undefined;
      if (reason)
        return memberRefused(reply, 409, reason);
      const diagnostic = { operation: request.routeOptions.url };
      request.log.error(diagnostic, 'Member command unavailable');
      return memberUnavailable(reply);
    }
  }
}

/** Look for a removal before checking the role receipt at the same command address. */
async function savedChange(options: GroupOptions, actor: string, memberId: string, commandId: string)
{
  const removal = await removalStatus(options, actor, memberId, commandId);
  return removal ?? roleStatus(options, actor, memberId, commandId);
}

/** Refuse malformed input without returning the request body to the browser. */
function invalidBody(_error: FastifyError, _request: FastifyRequest, reply: FastifyReply)
{
  reply.header('cache-control', 'no-store');
  return memberRefused(reply, 400);
}

/** Require a trusted organisation and check the origin of a browser write. */
function trustedRequest(request: FastifyRequest, config: AuthConfig,
  session: SessionData)
{
  if (!isOrganisationSession(config, session))
    return false;
  if (request.method !== 'POST')
    return true;
  return request.headers.origin === new URL(config.redirectUri).origin;
}

/** Identify a stale access check or a conflict reported by the command. */
function conflictReason(error: Error)
{
  if (error instanceof RoleConflict || error instanceof RemovalConflict)
    return error.message;
  if (isAuthorityChanged(error))
    return MemberRefusal.ConcurrentChange;
  return undefined;
}
