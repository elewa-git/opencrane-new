/** @file Disconnect a member’s own profile using its current saved revision. */
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
} from '../personal-connection-failure.ts';
import { integrationFailureSchema, invalidBody } from '../integration-failure.ts';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts/own-profile';
import { revokePersonalOAuth } from '@opencrane/tools-accounts/oauth/revoke';
import { changePersonalConnection } from '@opencrane/models/bearer-connections';
import { oauthConfigurationSchema } from '@opencrane/models/oauth-configuration';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { z } from 'zod';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth/request-session';
import { sameOrigin } from '../../members/guard.ts';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id, profileId: id });
const emptyQuery = z.strictObject({});
const bodySchema = z.strictObject({ changeRef: id, expectedSequence: z.int().nonnegative() });

/** Register the route for a member to disconnect their own tool profile. */
export function registerConnectionProfileRevoke(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions) {
  const postOptions = { bodyLimit: 4096, errorHandler: invalidBody };
  app.post('/api/my/tools/:serverId/profiles/:profileId/revoke', postOptions, handler);
  /** Check the session, origin and profile revision before requesting revocation. */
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
      try {
        const receipt = await revokeProfile(options, memberId, reference, body);
        return reply.send(receipt);
      } catch (error) {
        if (error instanceof MemberAccessRefused) {
          throw error;
        }
        const failure = integrationFailureSchema.parse(error);
        logPersonalConnectionFailure(request, failure, ConnectionOperation.Revoke);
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

/** Resolve the saved account and check its generation before revoking an OAuth profile. */
async function revokeProfile(options: GroupOptions, memberId: string,
  reference: z.infer<typeof parameters>, body: z.infer<typeof bodySchema>) {
  const input = { ...reference, ...body, userId: memberId, action: 'revoke' as const };
  const configuration = await options.loadOAuthConfiguration?.(reference.serverId);
  if (configuration === undefined) {
    return changePersonalConnection(options.store, options.binding, memberId, input);
  }
  if (!options.personalOAuth) {
    throw new Error('OAuth revoke unavailable');
  }
  const profile = await readOwnConnectionProfile(options.store, options.binding, memberId,
    reference);
  if (!profile?.generation) {
    throw new Error('OAuth profile unavailable');
  }
  const settings = oauthConfigurationSchema.parse(configuration);
  const command = { ...reference, ...body, userId: memberId,
    connectionId: settings.connectionId, expectedGeneration: profile.generation };
  return revokePersonalOAuth(options.store, options.binding, memberId, command,
    options.personalOAuth.db);
}
