/** @file Check member and admin requests to inspect or stop a hosted tool instance. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { PersonalConnectionReason } from './personal-connection-failure.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from '@opencrane/auth/config';
import { z } from 'zod';
import { integrationFailureSchema } from './integration-failure.ts';
import { McpInstanceRefusal, McpInstanceRefused } from '@opencrane/tools-catalogue/instances/refusal';
import {
  McpInstanceAction,
  mcpInstanceStatus,
  mcpInstanceChange,
  mcpInstanceCommand,
  mcpAdminInstanceStop,
  mcpAdminInstanceChange,
} from '@opencrane/tools-catalogue/instances/commands';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember } from '../members/guard.ts';
import type { McpInstanceOptions } from './instance.types.ts';

const id = recordIdSchema;
const instanceId = idSchema.regex(/^[a-f0-9]{64}$/u);
const instanceParams = z.strictObject({ serverId: id, profileId: id });
const instanceQuery = z.strictObject({ instanceId });
const changeParams = z.strictObject({ changeRef: id });
const changeQuery = instanceParams.extend({ instanceId });
const commandBody = z.strictObject({ changeRef: id, expectedSequence: z.int().nonnegative() });
const instancePath = '/api/my/tools/:serverId/profiles/:profileId/instance';
const adminPath = '/api/org/integrations/:serverId/instances/:instanceId';
const adminParams = z.strictObject({ serverId: id, instanceId });
const adminChangeParams = adminParams.extend({ changeRef: id });
const adminQuery = z.strictObject({ profileId: id });
const adminBody = commandBody.extend({ profileId: id });

/** Register the member and admin routes for individual tool runs. */
export function registerMcpInstanceRoutes(app: FastifyInstance, config: AuthConfig,
  options?: McpInstanceOptions)
{
  app.get(instancePath, handler);
  app.get('/api/my/tools/changes/:changeRef', handler);
  const postOptions = { bodyLimit: 4096, errorHandler: invalidBody };
  app.post(`${instancePath}/stop`, postOptions, handler);
  app.post(`${instancePath}/wake`, postOptions, handler);
  app.post(`${adminPath}/stop`, postOptions, handler);
  app.get(`${adminPath}/changes/:changeRef`, handler);

  /** Check the caller before reading a private reference or accepting a change. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    try
    {
      const checks = { write: request.method === 'POST' };
      const context = await requireMember(request, reply, config, options, checks);
      const configured = context.options;
      if (request.routeOptions.url === `${adminPath}/stop` ||
          request.routeOptions.url === `${adminPath}/changes/:changeRef`)
      {
        if (request.method === 'POST')
        {
          const parameters = adminParams.parse(request.params);
          const body = adminBody.parse(request.body);
          const reference = { ...parameters, profileId: body.profileId };
          const command = { changeRef: body.changeRef,
            expectedSequence: body.expectedSequence };
          return await mcpAdminInstanceStop(configured.store, configured.binding,
            context.memberId, reference, command);
        }
        const query = adminQuery.parse(request.query);
        const parameters = adminChangeParams.parse(request.params);
        const { changeRef } = parameters;
        const reference = { serverId: parameters.serverId,
          instanceId: parameters.instanceId, ...query };
        return await mcpAdminInstanceChange(configured.store, configured.binding,
          context.memberId, reference, changeRef);
      }
      if (request.routeOptions.url === '/api/my/tools/changes/:changeRef')
      {
        const reference = changeQuery.parse(request.query);
        const { changeRef } = changeParams.parse(request.params);
        return await mcpInstanceChange(configured.store, configured.binding,
          context.memberId, reference, changeRef);
      }
      const parameters = instanceParams.parse(request.params);
      const query = instanceQuery.parse(request.query);
      const reference = { ...parameters, ...query };
      if (request.method === 'GET')
      {
        return await mcpInstanceStatus(configured.store, configured.binding,
          context.memberId, reference);
      }
      const body = commandBody.parse(request.body);
      let action: typeof McpInstanceAction[keyof typeof McpInstanceAction] = McpInstanceAction.Stop;
      if (request.routeOptions.url === `${instancePath}/wake`)
      {
        action = McpInstanceAction.Wake;
      }
      const command = { ...body, action };
      return await mcpInstanceCommand(configured.store, configured.binding,
        context.memberId, reference, command);
    }
    catch (error)
    {
      const cause = integrationFailureSchema.parse(error);
      return instanceError(reply, cause);
    }
  }
}

/** Keep parser diagnostics and oversized request data out of the response. */
export function invalidBody(error: Error & { statusCode?: number }, _request: FastifyRequest,
  reply: FastifyReply, reason?: PersonalConnectionReason)
{
  reply.header('cache-control', 'no-store');
  const statusCode = error.statusCode === 413 ? 413 : 400;
  return reply.code(statusCode).send({ status: 'refused', ...(reason ? { reason } : {}) });
}

/** Keep missing and inaccessible runs indistinguishable in replies to the caller. */
export function instanceError(reply: FastifyReply,
  error: z.output<typeof integrationFailureSchema>)
{
  if (error instanceof MemberRefusal)
  {
    return reply.code(error.statusCode).send({ status: error.status });
  }
  if (error instanceof MemberAccessRefused)
  {
    return reply.code(403).send({ status: 'refused' });
  }
  if (error instanceof z.ZodError)
  {
    return reply.code(400).send({ status: 'refused' });
  }
  if (error instanceof McpInstanceRefused)
  {
    if (error.reason === McpInstanceRefusal.Reference)
    {
      // Keep missing and foreign references unknown; neither proves that an operation failed.
      return reply.code(404).send({ status: 'unknown' });
    }
    if (error.reason === McpInstanceRefusal.Unavailable)
    {
      return reply.code(409).send({ status: 'refused', reason: error.reason });
    }
    return reply.code(409).send({ status: 'refused' });
  }
  return reply.code(503).send({ status: 'unavailable' });
}
