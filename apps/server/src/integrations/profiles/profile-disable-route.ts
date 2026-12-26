/** @file Accept a request from an administrator to block a member’s personal profile. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth/request-session';
import { ProfileControl } from '@opencrane/events-connections/profiles';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { changePersonalConnection }
  from '@opencrane/models/bearer-connections';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import type { GroupOptions } from '@opencrane/tools-accounts/options';

import { sameOrigin } from '../../members/guard.ts';
import { invalidBody, sendIntegrationFailure } from '../integration-failure.ts';
import { emptyQuery, profileChange, profileBodyLimitBytes } from './profile-request.ts';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id, userId: id, profileId: id });

/** Accept administrator requests to block a profile without deleting the saved key. */
export function registerConnectionProfileDisable(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  const postOptions = { bodyLimit: profileBodyLimitBytes, errorHandler: invalidBody };
  const path = '/api/integrations/:serverId/members/:userId/profiles/:profileId/disable';
  app.post(path, postOptions, handler);
  /** Verify the session, site and request before asking Tools to check administrator access. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
    {
      return sendIntegrationFailure(reply, 401);
    }
    if (!isOrganisationSession(config, session) || !sameOrigin(request, config))
    {
      return sendIntegrationFailure(reply, 403);
    }
    if (!options)
    {
      return sendIntegrationFailure(reply, 503);
    }
    if (options.silo !== options.binding.silo)
    {
      return sendIntegrationFailure(reply, 403);
    }
    try
    {
      const reference = parameters.parse(request.params);
      emptyQuery.parse(request.query);
      const body = profileChange.parse(request.body);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
      {
        throw new MemberAccessRefused('Active membership required');
      }
      const input = { ...reference, ...body, action: ProfileControl.Disable };
      try
      {
        const receipt = await changePersonalConnection(options.store, options.binding,
          memberId, input);
        return reply.send(receipt);
      }
      catch (error)
      {
        if (error instanceof MemberAccessRefused)
        {
          throw error;
        }
        // Keep command failures private without repeating its permission decision.
        return sendIntegrationFailure(reply, 503);
      }
    }
    catch (error)
    {
      if (error instanceof MemberAccessRefused)
      {
        return sendIntegrationFailure(reply, 403);
      }
      if (error instanceof z.ZodError)
      {
        return sendIntegrationFailure(reply, 400);
      }
      return sendIntegrationFailure(reply, 503);
    }
  }
}
