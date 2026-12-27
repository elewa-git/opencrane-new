/** @file Tell chat which accounts the selected assistant still needs. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
  personalConnectionRefusal,
} from '../personal/personal-connection-failure.ts';
import { PersonalConnectionReason } from '../personal/personal-connection.types.ts';
import { integrationFailureSchema } from '../integration-failure.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { z } from 'zod';
import { personalConnectionNeeds } from '@opencrane/tools-accounts-personal/needs';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth-sessions/request';

const queryFields = { assistantId: recordIdSchema };
const queryObject = z.object(queryFields);
const querySchema = queryObject.strict();

/** Give chat a way to ask which connections the selected assistant still needs. */
export function registerPersonalConnectionNeeds(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  app.get('/api/my/tools/needs', handler);
  /** Resolve the requester from the session before looking up missing accounts. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      reply.code(401);
      const response = personalConnectionRefusal(PersonalConnectionReason.NoSession);
      return reply.send(response);
    }
    if (!isOrganisationSession(config, session)) {
      reply.code(403);
      const response = personalConnectionRefusal(PersonalConnectionReason.WrongOrganisation);
      return reply.send(response);
    }
    if (options && options.silo !== options.binding.silo) {
      reply.code(403);
      const response = personalConnectionRefusal(PersonalConnectionReason.WrongSilo);
      return reply.send(response);
    }
    if (!options) {
      reply.code(503);
      const response = personalConnectionRefusal(PersonalConnectionReason.Unavailable);
      return reply.send(response);
    }
    try {
      const query = querySchema.parse(request.query);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        throw new MemberAccessRefused('Active membership required');
      }
      const rows = await personalConnectionNeeds(options, memberId, query.assistantId, config);
      const response = { rows };
      return reply.send(response);
    } catch (error) {
      if (error instanceof z.ZodError) {
        reply.code(400);
        const response = personalConnectionRefusal(PersonalConnectionReason.InvalidInput);
        return reply.send(response);
      }
      if (error instanceof MemberAccessRefused) {
        reply.code(403);
        const response = personalConnectionRefusal(PersonalConnectionReason.AccessRequired);
        return reply.send(response);
      }
      const failure = integrationFailureSchema.parse(error);
      logPersonalConnectionFailure(request, failure, ConnectionOperation.Needs);
      reply.code(503);
      const response = personalConnectionRefusal(PersonalConnectionReason.Unavailable);
      return reply.send(response);
    }
  }
}
