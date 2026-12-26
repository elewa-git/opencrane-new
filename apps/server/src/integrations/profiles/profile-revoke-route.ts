/** @file Disconnect a member’s own profile using its current saved revision. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth/request-session';
import { ProfileControl } from '@opencrane/events-connections/profiles';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { changePersonalConnection } from '@opencrane/models/bearer-connections';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { revokePersonalOAuth } from '@opencrane/tools-accounts/oauth/revoke';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts/own-profile';

import { sameOrigin } from '../../members/guard.ts';
import { integrationFailureSchema, invalidBody, sendIntegrationFailure }
  from '../integration-failure.ts';
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
} from '../personal/personal-connection-failure.ts';
import { emptyQuery, profileChange, profileBodyLimitBytes } from './profile-request.ts';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id, profileId: id });

/** Register the route for a member to disconnect their own tool profile. */
export function registerConnectionProfileRevoke(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  const postOptions = { bodyLimit: profileBodyLimitBytes, errorHandler: invalidBody };
  app.post('/api/my/tools/:serverId/profiles/:profileId/revoke', postOptions, handler);
  /** Check the session, origin and profile revision before requesting revocation. */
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
      try
      {
        const receipt = await revokeProfile(options, memberId, reference, body);
        return reply.send(receipt);
      }
      catch (error)
      {
        if (error instanceof MemberAccessRefused)
        {
          throw error;
        }
        const failure = integrationFailureSchema.parse(error);
        logPersonalConnectionFailure(request, failure, ConnectionOperation.Revoke);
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

/** Resolve the saved account and check its generation before revoking an OAuth profile. */
async function revokeProfile(options: GroupOptions, memberId: string,
  reference: z.infer<typeof parameters>, body: z.infer<typeof profileChange>)
{
  const input = { ...reference, ...body, userId: memberId, action: ProfileControl.Revoke };
  const configuration = await options.loadOAuthConfiguration?.(reference.serverId);
  if (configuration === undefined)
  {
    return changePersonalConnection(options.store, options.binding, memberId, input);
  }
  if (!options.personalOAuth)
  {
    throw new Error('OAuth revoke unavailable');
  }
  const profile = await readOwnConnectionProfile(options.store, options.binding, memberId,
    reference);
  if (!profile?.generation)
  {
    throw new Error('OAuth profile unavailable');
  }
  const settings = oauthConfigurationSchema.parse(configuration);
  const command = { ...reference, ...body, userId: memberId,
    connectionId: settings.connectionId, expectedGeneration: profile.generation };
  return revokePersonalOAuth(options.store, options.binding, memberId, command,
    options.personalOAuth.db);
}
