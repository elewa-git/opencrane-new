/** @file List a member’s own profiles and require a fresh page when the list changes. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth/request-session';
import { ConversationListChanged } from '@opencrane/conversations/list-cursor';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { profileListQuery, readOwnConnectionList } from '@opencrane/tools-accounts/profile-list';

import { sendIntegrationFailure } from '../integration-failure.ts';
import { hasGetBody } from './profile-request.ts';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id });

/** Expose only the profiles owned by the signed-in member. */
export function registerConnectionProfileList(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  app.get('/api/my/tools/:serverId/profiles', handler);
  /** Check the session and page cursor before returning this member’s profiles. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
    {
      return sendIntegrationFailure(reply, 401);
    }
    if (!isOrganisationSession(config, session) ||
        (options && options.silo !== options.binding.silo))
    {
      return sendIntegrationFailure(reply, 403);
    }
    if (!options)
    {
      return sendIntegrationFailure(reply, 503);
    }
    const reference = parameters.safeParse(request.params);
    const query = profileListQuery.safeParse(request.query);
    if (!reference.success || !query.success || hasGetBody(request))
    {
      return sendIntegrationFailure(reply, 400);
    }
    try
    {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
      {
        throw new MemberAccessRefused('Active membership required');
      }
      const page = await readOwnConnectionList(options, memberId, reference.data.serverId,
        query.data, config.cookieSecret);
      return reply.send(page);
    }
    catch (error)
    {
      if (error instanceof MemberAccessRefused)
      {
        return sendIntegrationFailure(reply, 403);
      }
      if (error instanceof ConversationListChanged)
      {
        return sendIntegrationFailure(reply, 409);
      }
      return sendIntegrationFailure(reply, 503);
    }
  }
}
