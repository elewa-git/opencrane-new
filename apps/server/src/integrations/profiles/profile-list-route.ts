/** @file List a member’s own profiles and require a fresh page when the list changes. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import { ListChanged } from '@opencrane/projections-pagination';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { profileListQuery, readOwnConnectionList } from '@opencrane/tools-accounts-profiles-admin/list';

import { sendIntegrationFailure } from '../integration-failure.ts';
import { hasGetBody, profileSession } from './profile-request.ts';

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
    const caller = profileSession(request, reply, config, options);
    if ('refusal' in caller)
      return sendIntegrationFailure(reply, caller.refusal);
    const reference = parameters.safeParse(request.params);
    const query = profileListQuery.safeParse(request.query);
    if (!reference.success || !query.success || hasGetBody(request))
    {
      return sendIntegrationFailure(reply, 400);
    }
    try
    {
      const memberId = await caller.memberId();
      const page = await readOwnConnectionList(caller.options, memberId,
        reference.data.serverId, query.data, config.cookieSecret);
      return reply.send(page);
    }
    catch (error)
    {
      if (error instanceof MemberAccessRefused)
      {
        return sendIntegrationFailure(reply, 403);
      }
      if (error instanceof ListChanged)
      {
        return sendIntegrationFailure(reply, 409);
      }
      return sendIntegrationFailure(reply, 503);
    }
  }
}
