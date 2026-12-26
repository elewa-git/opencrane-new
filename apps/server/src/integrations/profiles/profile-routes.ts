/** @file Connect profile and receipt reads to the member and administrator access checks. */
import { hasGetBody } from './profile-request.ts';
import { registerPersonalOAuthRoutes } from '../personal-oauth-routes.ts';
import { registerToolPermissions } from '../tool-permissions.ts';
import { registerAddonRequests } from '../requests/addon-requests.ts';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { registerPersonalConnectionNeeds } from '../personal-needs-route.ts';
import { registerPersonalKeyRoutes } from '../personal-key-routes.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { readAdminConnectionProfile } from '@opencrane/tools-accounts/admin-profile';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts/own-profile';
import { readOwnConnectionChange } from '@opencrane/tools-accounts/own-change';
import { readOwnSelectionChange } from '@opencrane/tools-accounts/selection-change';
import { readAdminDisableChange } from '@opencrane/tools-accounts/admin-disable';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { z } from 'zod';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth/request-session';
import { registerConnectionProfileRevoke } from './profile-revoke-route.ts';
import { registerConnectionSelection } from '../selection-route.ts';
import { registerConnectionProfileList } from './profile-list-route.ts';
import { registerMyTools } from '../my-tools.ts';
import type { IntegrationOptions } from '../routes.ts';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id, profileId: id });
const adminParameters = parameters.extend({ userId: id });
const changeParameters = parameters.extend({ changeRef: id });
const adminChangeParameters = adminParameters.extend({ changeRef: id });
const selectionParameters = z.strictObject({ serverId: id, changeRef: id });
const emptyQuery = z.strictObject({});

/** Register personal tool settings and the routes that recover an earlier change. */
export function registerConnectionProfileRead(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions, catalogue?: IntegrationOptions['catalogue']) {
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
  async function adminHandler(request: FastifyRequest, reply: FastifyReply) {
    return read(request, reply, adminParameters, readAdminConnectionProfile);
  }
  /** Let the administrator who blocked a profile recover that decision. */
  async function adminChangeHandler(request: FastifyRequest, reply: FastifyReply) {
    return read(request, reply, adminChangeParameters, readAdminDisableChange);
  }
  /** Look up this member’s saved account choice by its change reference. */
  async function selectionHandler(request: FastifyRequest, reply: FastifyReply) {
    return read(request, reply, selectionParameters, readOwnSelectionChange);
  }
  /** Show this member the saved state of a single profile. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    return read(request, reply, parameters, readOwnConnectionProfile);
  }
  /** Look up a change the member made to their own connection. */
  async function changeHandler(request: FastifyRequest, reply: FastifyReply) {
    return read(request, reply, changeParameters, readOwnConnectionChange);
  }
  /** Check the session and request before asking Tools which details the member may see. */
  async function read(request: FastifyRequest, reply: FastifyReply,
    schema: typeof parameters | typeof adminParameters | typeof changeParameters |
      typeof adminChangeParameters |
      typeof selectionParameters,
    reader: typeof readOwnConnectionProfile | typeof readOwnConnectionChange |
      typeof readOwnSelectionChange | typeof readAdminConnectionProfile |
      typeof readAdminDisableChange) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return reply.code(401).send({ status: 'refused' });
    }
    if (!isOrganisationSession(config, session)) {
      return reply.code(403).send({ status: 'refused' });
    }
    if (!options) {
      return reply.code(503).send({ status: 'unavailable' });
    }
    if (options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused' });
    }
    try {
      const reference = schema.parse(request.params);
      emptyQuery.parse(request.query);
      // Reject body framing too: Fastify does not parse bodies on GET requests.
      if (hasGetBody(request)) {
        return reply.code(400).send({ status: 'refused' });
      }
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        throw new MemberAccessRefused('Active membership required');
      }
      const metadata = await reader(options.store, options.binding,
        memberId, reference);
      if (!metadata) {
        return reply.code(404).send({ status: 'unknown' });
      }
      return reply.send(metadata);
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
