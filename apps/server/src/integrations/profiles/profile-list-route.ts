/** @file List a member’s own profiles and require a fresh page when the list changes. */
import { hasGetBody } from './profile-request.ts';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { ConversationListChanged } from '@opencrane/conversations/list-cursor';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth/request-session';
import { profileListQuery, readOwnConnectionList } from '@opencrane/tools-accounts/profile-list';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id });

/** Expose only the profiles owned by the signed-in member. */
export function registerConnectionProfileList(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions) {
  app.get('/api/my/tools/:serverId/profiles', handler);
  /** Check the session and page cursor before returning this member’s profiles. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) return reply.code(401).send({ status: 'refused' });
    if (!isOrganisationSession(config, session) ||
        (options && options.silo !== options.binding.silo)) {
      return reply.code(403).send({ status: 'refused' });
    }
    if (!options) return reply.code(503).send({ status: 'unavailable' });
    const reference = parameters.safeParse(request.params);
    const query = profileListQuery.safeParse(request.query);
    if (!reference.success || !query.success || hasGetBody(request)) {
      return reply.code(400).send({ status: 'refused' });
    }
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) throw new MemberAccessRefused('Active membership required');
      const page = await readOwnConnectionList(options, memberId, reference.data.serverId,
        query.data, config.cookieSecret);
      return reply.send(page);
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        return reply.code(403).send({ status: 'refused' });
      }
      if (error instanceof ConversationListChanged) {
        return reply.code(409).send({ status: 'restart' });
      }
      return reply.code(503).send({ status: 'unavailable' });
    }
  }
}
