import { isOrganisationSession, type AuthConfig } from '@opencrane/auth';
import { requestAddon, decideAddon }
  from '@opencrane/models';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people';
import { isToolReviewCurrent, readAddonRequests } from '@opencrane/projections';
import { addonRequestsSchema } from '@opencrane/protocol';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { GroupOptions } from '../members/group-routes.ts';
import { sessionFor } from '../members/routes.ts';
import type { IntegrationOptions } from './routes.ts';

const emptyQuery = z.strictObject({});
const parameters = z.strictObject({ requestId: z.uuid() });
type Catalogue = IntegrationOptions['catalogue'];
export type AddonRefusalReason = 'no_session' | 'wrong_silo' | 'wrong_origin' |
  'admin_required' | 'access_required' | 'invalid_input';

export function registerAddonRequests(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions, catalogue?: Catalogue) {
  const personalMethods: ('GET' | 'POST')[] = ['GET', 'POST'];
  const personalRoute = { method: personalMethods, url: '/api/my/addon-requests',
    bodyLimit: 32768, handler: own } as const;
  app.route(personalRoute);
  app.get('/api/org/addon-requests', admin);
  const decisionOptions = { bodyLimit: 32768 };
  app.post('/api/org/addon-requests/:requestId/decision', decisionOptions, admin);

  async function own(request: FastifyRequest, reply: FastifyReply) {
    return handle(request, reply, false);
  }
  async function admin(request: FastifyRequest, reply: FastifyReply) {
    return handle(request, reply, true);
  }
  async function handle(request: FastifyRequest, reply: FastifyReply, admin: boolean) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      reply.code(401);
      return reply.send(refusal('no_session'));
    }
    if (!options) {
      const response = { status: 'unavailable' };
      reply.code(503);
      return reply.send(response);
    }
    if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
      reply.code(403);
      return reply.send(refusal('wrong_silo'));
    }
    if (!trustedOrigin(request, config)) {
      reply.code(403);
      return reply.send(refusal('wrong_origin'));
    }
    try {
      emptyQuery.parse(request.query);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        throw new MemberAccessRefused('Active membership required');
      }
      if (request.method === 'GET') {
        return await listRequests(reply, options, memberId, admin, catalogue);
      }
      const role = admin ? 'admin' : 'member';
      await readActiveMember(options.store, options.binding, memberId, role);
      let result;
      if (admin) {
        const { requestId } = parameters.parse(request.params);
        result = await decideAddon(options.store, options.binding, memberId,
          requestId, request.body);
      } else {
        result = await requestAddon(options.store, options.binding, memberId, request.body);
      }
      if (result.status === 'unavailable') {
        request.log.error({ err: result.cause }, 'Add-on request append unavailable');
      }
      const statusCode = appendStatus(result.status, admin);
      const response = { status: result.status };
      reply.code(statusCode);
      return reply.send(response);
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        const reason = admin ? 'admin_required' : 'access_required';
        reply.code(403);
        return reply.send(refusal(reason));
      }
      if (error instanceof z.ZodError) {
        reply.code(400);
        return reply.send(refusal('invalid_input'));
      }
      request.log.error({ err: error }, 'Add-on requests unavailable');
      const response = { status: 'unavailable' };
      reply.code(503);
      return reply.send(response);
    }
  }
}

async function listRequests(reply: FastifyReply, options: GroupOptions,
  memberId: string, admin: boolean, catalogue?: Catalogue) {
  const rows = await readAddonRequests(options.db, options.silo, admin ? undefined : memberId);
  const tools = [];
  if (admin && catalogue) {
    const servers = await catalogue.rows(options.silo);
    for (const server of servers) {
      const policy = await catalogue.tools(options.silo, server.serverId);
      if (isToolReviewCurrent(policy)) {
        const tool = { serverId: server.serverId, name: server.name };
        tools.push(tool);
      }
    }
  }
  // Check membership after loading so a removed member cannot receive the list.
  await readActiveMember(options.store, options.binding, memberId, admin ? 'admin' : 'member');
  const page = { rows, tools };
  const response = addonRequestsSchema.parse(page);
  return reply.send(response);
}

function appendStatus(status: string, admin: boolean): number {
  if (status === 'appended') {
    return admin ? 200 : 201;
  }
  if (status === 'unavailable') {
    return 503;
  }
  return 409;
}

function trustedOrigin(request: FastifyRequest, config: AuthConfig): boolean {
  if (request.method !== 'POST') {
    return true;
  }
  return request.headers.origin === new URL(config.redirectUri).origin;
}

function refusal(reason: AddonRefusalReason) {
  return { status: 'refused' as const, reason };
}
