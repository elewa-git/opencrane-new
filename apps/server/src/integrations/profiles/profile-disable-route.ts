/** @file Accept a request from an administrator to block a member’s personal profile. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { AuthConfig } from '@opencrane/auth/config';
import { ProfileControl } from '@opencrane/events-connections/profiles';
import { changePersonalConnection } from '@opencrane/models/bearer-connections';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { GroupOptions } from '@opencrane/tools-accounts/options';

import { sendIntegrationFailure } from '../integration-failure.ts';
import { adminParameters, profilePostOptions, readProfileChange } from './profile-request.ts';

/** Accept administrator requests to block a profile without deleting the saved key. */
export function registerConnectionProfileDisable(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  const path = '/api/integrations/:serverId/members/:userId/profiles/:profileId/disable';
  app.post(path, profilePostOptions, handler);
  /** Verify the session, site and request before asking Tools to check administrator access. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    const command = await readProfileChange(request, reply, config, options, adminParameters);
    if ('refusal' in command)
      return sendIntegrationFailure(reply, command.refusal);

    const { reference, body, memberId } = command;
    try
    {
      const input = { ...reference, ...body, action: ProfileControl.Disable };
      const { store, binding } = command.options;
      const receipt = await changePersonalConnection(store, binding, memberId, input);
      return reply.send(receipt);
    }
    catch (error)
    {
      if (error instanceof MemberAccessRefused)
        return sendIntegrationFailure(reply, 403);
      return sendIntegrationFailure(reply, 503);
    }
  }
}
