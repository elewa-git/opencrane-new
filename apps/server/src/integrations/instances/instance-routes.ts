/** @file Check member and admin requests to inspect or stop a hosted tool instance. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import {
  McpInstanceAction, mcpInstanceStatus, mcpInstanceChange, mcpInstanceCommand,
  mcpAdminInstanceStop, mcpAdminInstanceChange,
} from '@opencrane/tools-instances/commands';
import { McpInstanceOutcome } from '@opencrane/tools-instances-results/outcome';
import { McpInstanceRefusal, McpInstanceRefused } from '@opencrane/tools-instances-results/refusal';

import { requireMember } from '../../members/guard.ts';
import { integrationFailureSchema, invalidBody } from '../integration-failure.ts';
import { IntegrationStatus } from '../integration-status.ts';
import { instanceBodyLimitBytes, instanceId } from './instance-input.ts';
import type { McpInstanceOptions } from './instance.types.ts';

const id = recordIdSchema;
const instanceParams = z.strictObject({ serverId: id, profileId: id });
const instanceQuery = z.strictObject({ instanceId });
const changeParams = z.strictObject({ changeRef: id });
const changeQuery = instanceParams.extend({ instanceId });
const sequenceNumber = z.int();
const expectedSequence = sequenceNumber.nonnegative();
const commandBody = z.strictObject({ changeRef: id, expectedSequence });
const memberChangePath = '/api/my/tools/changes/:changeRef';
const instancePath = '/api/my/tools/:serverId/profiles/:profileId/instance';
const adminPath = '/api/org/integrations/:serverId/instances/:instanceId';
const adminStopPath = `${adminPath}/stop`;
const adminChangePath = `${adminPath}/changes/:changeRef`;
const wakePath = `${instancePath}/wake`;
const adminParams = z.strictObject({ serverId: id, instanceId });
const adminChangeParams = adminParams.extend({ changeRef: id });
const adminQuery = z.strictObject({ profileId: id });
const adminBody = commandBody.extend({ profileId: id });

/** Register the member and admin routes for individual tool runs. */
export function registerMcpInstanceRoutes(app: FastifyInstance, config: AuthConfig,
  options?: McpInstanceOptions)
{
  app.get(instancePath, handler);
  app.get(memberChangePath, handler);
  const postOptions = { bodyLimit: instanceBodyLimitBytes, errorHandler: invalidBody };
  app.post(`${instancePath}/stop`, postOptions, handler);
  app.post(wakePath, postOptions, handler);
  app.post(adminStopPath, postOptions, handler);
  app.get(adminChangePath, handler);

  /** Check the caller before reading a private reference or accepting a change. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    try
    {
      const checks = { write: request.method === 'POST' };
      const context = await requireMember(request, reply, config, options, checks);
      const configured = context.options;
      if (request.routeOptions.url === adminStopPath ||
          request.routeOptions.url === adminChangePath)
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
      if (request.routeOptions.url === memberChangePath)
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
      if (request.routeOptions.url === wakePath)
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

/** Keep missing and inaccessible runs indistinguishable in replies to the caller. */
export function instanceError(reply: FastifyReply,
  error: z.output<typeof integrationFailureSchema>)
{
  if (error instanceof MemberRefusal)
  {
    reply.code(error.statusCode);
    return reply.send({ status: error.status });
  }
  if (error instanceof MemberAccessRefused)
  {
    reply.code(403);
    return reply.send({ status: IntegrationStatus.Refused });
  }
  if (error instanceof z.ZodError)
  {
    reply.code(400);
    return reply.send({ status: IntegrationStatus.Refused });
  }
  if (error instanceof McpInstanceRefused)
  {
    if (error.reason === McpInstanceRefusal.Reference)
    {
      // A missing or inaccessible reference leaves the outcome unconfirmed.
      reply.code(404);
      return reply.send({ status: McpInstanceOutcome.Unknown });
    }
    if (error.reason === McpInstanceRefusal.Unavailable)
    {
      reply.code(409);
      return reply.send({ status: IntegrationStatus.Refused, reason: error.reason });
    }
    reply.code(409);
    return reply.send({ status: IntegrationStatus.Refused });
  }
  reply.code(503);
  return reply.send({ status: IntegrationStatus.Unavailable });
}
