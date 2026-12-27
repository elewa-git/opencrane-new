/** @file Connect profile and receipt reads to the member and administrator access checks. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth/request-session';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { readAdminDisableChange } from '@opencrane/tools-accounts/admin-disable';
import { readAdminConnectionProfile } from '@opencrane/tools-accounts/admin-profile';
import type { GroupOptions, AccountRouteOptions } from '@opencrane/tools-accounts/options';
import { readOwnConnectionChange } from '@opencrane/tools-accounts/own-change';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts/own-profile';
import { readOwnSelectionChange } from '@opencrane/tools-accounts/selection-change';

import { registerMyTools } from '../access/my-tools.ts';
import { registerPersonalKeyRoutes } from '../personal/personal-key-routes.ts';
import { registerPersonalConnectionNeeds } from '../access/personal-needs-route.ts';
import { registerPersonalOAuthRoutes } from '../personal/personal-oauth-routes.ts';
import { registerAddonRequests } from '../requests/addon-requests.ts';
import type { IntegrationOptions } from '../routes.ts';
import { registerConnectionSelection } from '../access/selection-route.ts';
import { registerToolPermissions } from '../access/tool-permissions.ts';
import { registerConnectionProfileList } from './profile-list-route.ts';
import { sendIntegrationFailure } from '../integration-failure.ts';
import { emptyQuery, hasGetBody } from './profile-request.ts';
import { registerConnectionProfileRevoke } from './profile-revoke-route.ts';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id, profileId: id });
const adminParameters = parameters.extend({ userId: id });
const changeParameters = parameters.extend({ changeRef: id });
const adminChangeParameters = adminParameters.extend({ changeRef: id });
const selectionParameters = z.strictObject({ serverId: id, changeRef: id });

/** Register personal tool settings and the routes that recover an earlier change. */
export function registerConnectionProfileRead(app: FastifyInstance, config: AuthConfig,
  options?: AccountRouteOptions, catalogue?: IntegrationOptions['catalogue'])
{
  const read = profileReader(config, options);
  registerMyTools(app, config, options, catalogue);
  registerToolPermissions(app, config, options, catalogue);
  registerAddonRequests(app, config, options, catalogue);
  registerPersonalKeyRoutes(app, config, options);
  registerPersonalOAuthRoutes(app, config, options);
  registerPersonalConnectionNeeds(app, config, options);
  registerConnectionSelection(app, config, options);
  registerConnectionProfileRevoke(app, config, options);
  registerConnectionProfileList(app, config, options);
  app.get('/api/integrations/:serverId/members/:userId/profiles/:profileId', adminHandler);
  app.get('/api/integrations/:serverId/members/:userId/profiles/:profileId/disable/changes/:changeRef',
    adminChangeHandler);
  app.get('/api/my/tools/:serverId/profiles/:profileId', handler);
  app.get('/api/my/tools/:serverId/profiles/:profileId/changes/:changeRef', changeHandler);
  app.get('/api/my/tools/:serverId/selection/changes/:changeRef', selectionHandler);
  /** Show the profile fields an administrator can inspect. */
  async function adminHandler(request: FastifyRequest, reply: FastifyReply)
  {
    return read(request, reply, adminParameters, readAdminConnectionProfile);
  }
  /** Let the administrator who blocked a profile recover that decision. */
  async function adminChangeHandler(request: FastifyRequest, reply: FastifyReply)
  {
    return read(request, reply, adminChangeParameters, readAdminDisableChange);
  }
  /** Look up this member’s saved account choice by its change reference. */
  async function selectionHandler(request: FastifyRequest, reply: FastifyReply)
  {
    return read(request, reply, selectionParameters, readOwnSelectionChange);
  }
  /** Show this member the saved state of a single profile. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    return read(request, reply, parameters, readOwnConnectionProfile);
  }
  /** Look up a change the member made to their own connection. */
  async function changeHandler(request: FastifyRequest, reply: FastifyReply)
  {
    return read(request, reply, changeParameters, readOwnConnectionChange);
  }
}

/** Keep the same access checks for a profile, a change receipt and an account choice. */
function profileReader(config: AuthConfig, options?: GroupOptions)
{
  return read;

  /** Check the session and request before asking Tools which details the member may see. */
  async function read(request: FastifyRequest, reply: FastifyReply,
    schema: typeof parameters | typeof adminParameters | typeof changeParameters |
      typeof adminChangeParameters |
      typeof selectionParameters,
    reader: typeof readOwnConnectionProfile | typeof readOwnConnectionChange |
      typeof readOwnSelectionChange | typeof readAdminConnectionProfile |
      typeof readAdminDisableChange)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
    {
      return sendIntegrationFailure(reply, 401);
    }
    if (!isOrganisationSession(config, session))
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
      const reference = schema.parse(request.params);
      emptyQuery.parse(request.query);
      // Reject body framing too: Fastify does not parse bodies on GET requests.
      if (hasGetBody(request))
      {
        return sendIntegrationFailure(reply, 400);
      }
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
      {
        throw new MemberAccessRefused('Active membership required');
      }
      const metadata = await reader(options.store, options.binding,
        memberId, reference);
      if (!metadata)
      {
        return sendIntegrationFailure(reply, 404);
      }
      return reply.send(metadata);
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
