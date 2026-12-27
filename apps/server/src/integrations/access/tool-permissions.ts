/** @file Read and save the current member’s permission for each tool on a server. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { requirePersonalConnectionAccess } from '@opencrane/tools-credentials-choice';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { readPersonalToolPermissions } from '@opencrane/projections-tools-permissions';
import { personalToolChoiceSchema, personalToolPermissionsSchema }
  from '@opencrane/protocol-tools-permissions';
import type { PersonalToolPermission } from '@opencrane/protocol-tools-permissions/types';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { setPersonalToolChoice } from '@opencrane/tools-catalogue-access/tool-permissions';

import { requireMember } from '../../members/guard.ts';
import { integrationFailureSchema, invalidBody } from '../integration-failure.ts';
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
  personalConnectionRefusal,
} from '../personal/personal-connection-failure.ts';
import { PersonalConnectionReason } from '../personal/personal-connection.types.ts';
import type { IntegrationOptions } from '../routes.ts';

const permissionLimitBytes = 4096;
const parameters = z.strictObject({ serverId: recordIdSchema });
const emptyQuery = z.strictObject({});
const unavailable = personalConnectionRefusal(PersonalConnectionReason.Unavailable);
const accessRequired = personalConnectionRefusal(PersonalConnectionReason.AccessRequired);
const invalidInput = personalConnectionRefusal(PersonalConnectionReason.InvalidInput);

/** Let members review or change their own permissions for a tool server. */
export function registerToolPermissions(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions, catalogue?: IntegrationOptions['catalogue'])
{
  const url = '/api/my/tools/:serverId/permissions';
  app.get(url, handler);
  const postOptions = { bodyLimit: permissionLimitBytes, errorHandler: invalidBody };
  app.post(url, postOptions, handler);

  /** Check membership and request details before loading permissions or saving a choice. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    try {
      const write = request.method === 'POST';
      const checks = { write };
      const context = await requireMember(request, reply, config, options, checks);
      const { memberId, options: available } = context;
      const { serverId } = parameters.parse(request.params);
      emptyQuery.parse(request.query);
      if (write)
      {
        const command = personalToolChoiceSchema.parse(request.body);
        const result = await setPersonalToolChoice(available.store, available.binding,
          memberId, serverId, command);
        if (result.status === AppendStatus.Conflict) {
          reply.code(409);
          return reply.send(result);
        }
        if (result.status === AppendStatus.Unavailable) {
          const failure = integrationFailureSchema.parse(result.cause);
          logPersonalConnectionFailure(request, failure, ConnectionOperation.Save);
        }
        if (result.status !== AppendStatus.Appended) {
          reply.code(503);
          return reply.send(unavailable);
        }
        return reply.send(result);
      }
      await requirePersonalConnectionAccess(available.store, available.binding, memberId, serverId);
      if (!catalogue) {
        reply.code(503);
        return reply.send(unavailable);
      }
      const policy = await catalogue.tools(available.silo, serverId);
      const saved = await readPersonalToolPermissions(available.db, available.silo, memberId, serverId);
      const rows: PersonalToolPermission[] = [];
      for (const tool of policy?.tools ?? []) {
        /** Find this tool’s saved choice before falling back to its default permission. */
        function matchesTool(choice: Pick<PersonalToolPermission, 'toolName'>)
        {
          return choice.toolName === tool.name;
        }
        const choice = saved.find(matchesTool);
        const selected = choice ?? { toolName: tool.name, mode: null, sequence: 0 };
        rows.push(selected);
      }
      const page = { rows };
      const result = personalToolPermissionsSchema.parse(page);
      return reply.send(result);
    } catch (error) {
      if (error instanceof MemberRefusal) {
        const refusal = { status: error.status, reason: error.status };
        reply.code(error.statusCode);
        return reply.send(refusal);
      }
      if (error instanceof MemberAccessRefused) {
        reply.code(403);
        return reply.send(accessRequired);
      }
      if (error instanceof z.ZodError) {
        reply.code(400);
        return reply.send(invalidInput);
      }
      const failure = integrationFailureSchema.parse(error);
      logPersonalConnectionFailure(request, failure, ConnectionOperation.List);
      reply.code(503);
      return reply.send(unavailable);
    }
  }
}
