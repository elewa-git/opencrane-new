/** @file Accept a request from an administrator to block a member’s personal profile. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { changePersonalConnection }
  from '@opencrane/models/bearer-connections';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { z } from 'zod';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth/request-session';
import { sameOrigin } from '../../members/guard.ts';
import { invalidBody } from '../integration-failure.ts';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id, userId: id, profileId: id });
const emptyQuery = z.strictObject({});
const bodySchema = z.strictObject({ changeRef: id, expectedSequence: z.int().nonnegative() });

/** Accept administrator requests to block a profile without deleting the saved key. */
export function registerConnectionProfileDisable(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions) {
  const postOptions = { bodyLimit: 4096, errorHandler: invalidBody };
  const path = '/api/integrations/:serverId/members/:userId/profiles/:profileId/disable';
  app.post(path, postOptions, handler);
  /** Verify the session, site and request before asking Tools to check administrator access. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return reply.code(401).send({ status: 'refused' });
    }
    if (!isOrganisationSession(config, session) || !sameOrigin(request, config)) {
      return reply.code(403).send({ status: 'refused' });
    }
    if (!options) {
      return reply.code(503).send({ status: 'unavailable' });
    }
    if (options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused' });
    }
    try {
      const reference = parameters.parse(request.params);
      emptyQuery.parse(request.query);
      const body = bodySchema.parse(request.body);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        throw new MemberAccessRefused('Active membership required');
      }
      const input = { ...reference, ...body, action: 'disable' as const };
      try {
        const receipt = await changePersonalConnection(options.store, options.binding,
          memberId, input);
        return reply.send(receipt);
      } catch (error) {
        if (error instanceof MemberAccessRefused) {
          throw error;
        }
        // Keep command failures private without repeating its permission decision.
        return reply.code(503).send({ status: 'unavailable' });
      }
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        return reply.code(403).send({ status: 'refused' });
      }
      if (error instanceof z.ZodError) {
        return reply.code(400).send({ status: 'refused' });
      }
      return reply.code(503).send({ status: 'unavailable' });
    }
  }
}
