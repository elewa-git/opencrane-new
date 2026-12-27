/** @file Disconnect a member’s own profile using its current saved revision. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import { ProfileControl } from '@opencrane/events-connections/profiles';
import { changePersonalConnection } from '@opencrane/models/bearer-connections';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { revokePersonalOAuth } from '@opencrane/tools-accounts-oauth-revocation';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts-profiles-personal/profile';

import { integrationFailureSchema, sendIntegrationFailure }
  from '../integration-failure.ts';
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
} from '../personal/personal-connection-failure.ts';
import {
  type profileChange, profileParameters, profilePostOptions, readProfileChange,
} from './profile-request.ts';

/** Register the route for a member to disconnect their own tool profile. */
export function registerConnectionProfileRevoke(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  app.post('/api/my/tools/:serverId/profiles/:profileId/revoke', profilePostOptions, handler);
  /** Check the session, origin and profile revision before requesting revocation. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    const command = await readProfileChange(request, reply, config, options, profileParameters);
    if ('refusal' in command)
      return sendIntegrationFailure(reply, command.refusal);

    const { reference, body, memberId } = command;
    try
    {
      const receipt = await revokeProfile(command.options, memberId, reference, body);
      return reply.send(receipt);
    }
    catch (error)
    {
      if (error instanceof MemberAccessRefused)
        return sendIntegrationFailure(reply, 403);
      const failure = integrationFailureSchema.parse(error);
      logPersonalConnectionFailure(request, failure, ConnectionOperation.Revoke);
      return sendIntegrationFailure(reply, 503);
    }
  }
}

/** Resolve the saved account and check its generation before revoking an OAuth profile. */
async function revokeProfile(options: GroupOptions, memberId: string,
  reference: z.infer<typeof profileParameters>, body: z.infer<typeof profileChange>)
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
