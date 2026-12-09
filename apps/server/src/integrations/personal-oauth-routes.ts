import { personalOAuthConsentCommandSchema as startSchema } from '@opencrane/protocol';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth';
import { recordIdSchema } from '@opencrane/events';
import { MemberAccessRefused, readActiveMember, readConnectionSelection, requirePersonalConnectionAccess }
  from '@opencrane/models';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { GroupOptions } from '../members/group-routes.ts';
import { sessionFor } from '../members/routes.ts';
import { sameOrigin } from '../members/guard.ts';
import { invalidBody } from './instance-routes.ts';
import { logPersonalConnectionFailure } from './personal-connection-failure.ts';
import { beginPersonalOAuth, finishPersonalOAuth, personalOAuthStatus, cancelPersonalOAuth }
  from './personal-oauth-actions.ts';
import { oauthSessionDigest, readOAuthHandoff, saveOAuthHandoff, personalOAuthCallbackPath,
  type PersonalOAuthContext } from './personal-oauth-context.ts';

const parametersSchema = z.strictObject({ serverId: recordIdSchema });
const emptySchema = z.strictObject({});

export function registerPersonalOAuthRoutes(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions) {
  const postOptions = { bodyLimit: 2048, errorHandler: invalidBody };
  app.post('/api/my/tools/:serverId/oauth/consent', postOptions, handler);
  app.get(personalOAuthCallbackPath, handler);
  app.get('/api/my/tools/oauth/completion', handler);
  app.post('/api/my/tools/oauth/completion', postOptions, handler);

  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    reply.header('referrer-policy', 'no-referrer');
    const session = sessionFor(request, config, new Date());
    if (!session) return reply.code(401).send({ status: 'refused' });
    if (!trustedRequest(request, config, session)) {
      return reply.code(403).send({ status: 'refused' });
    }
    if (!options?.personalOAuth || !options.loadOAuthConfiguration) {
      return reply.code(503).send({ status: 'unavailable' });
    }
    if (options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused' });
    }
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) throw new MemberAccessRefused('Active membership required');
      const dependencies = options.personalOAuth;
      const loadConfiguration = options.loadOAuthConfiguration;
      const identity = { siloId: options.silo, userId: memberId };
      const redirectUri = new URL(personalOAuthCallbackPath, config.redirectUri).href;
      if (request.routeOptions.url?.endsWith('/consent')) {
        const handoff = await prepareHandoff(request, config, options, memberId);
        const context = { options, dependencies, loadConfiguration, handoff };
        const started = await beginPersonalOAuth(context, redirectUri);
        saveOAuthHandoff(reply, config, { ...handoff, appendUntil: started.appendUntil });
        return reply.send({ consentUrl: started.consentUrl, scopes: started.scopes });
      }
      const handoff = readOAuthHandoff(request, config, identity);
      const context: PersonalOAuthContext = { options, dependencies, loadConfiguration, handoff };
      if (request.routeOptions.url === personalOAuthCallbackPath) {
        const url = new URL(request.raw.url!, config.redirectUri);
        const callback = { redirectUri, parameters: url.searchParams };
        return await completeCallback(context, callback, reply, config);
      }
      emptySchema.parse(request.query);
      if (handoff.cancelled) {
        await readActiveMember(options.store, options.binding, memberId);
        return reply.send({ status: 'cancelled' });
      }
      if (request.method === 'POST') {
        emptySchema.parse(request.body);
        return reply.send(await finishPersonalOAuth(context));
      }
      return reply.send(await personalOAuthStatus(context));
    } catch (error) {
      return oauthFailure(request, reply, error);
    }
  }
}

async function prepareHandoff(request: FastifyRequest, config: AuthConfig,
  options: GroupOptions, memberId: string) {
  const { serverId } = parametersSchema.parse(request.params);
  const body = startSchema.parse(request.body);
  emptySchema.parse(request.query);
  await requirePersonalConnectionAccess(options.store, options.binding, memberId, serverId);
  const readOptions = { loadConfiguration: options.loadOAuthConfiguration, requireGrant: true };
  const selection = await readConnectionSelection(options.store, options.binding,
    memberId, serverId, readOptions);
  const configuration = await options.loadOAuthConfiguration!(serverId);
  const connection = z.object({ connectionId: recordIdSchema }).parse(configuration);
  const memberRevision = await options.store.head(`member-${memberId}`, performance.now() + 10_000);
  const sessionDigest = oauthSessionDigest(request, config);
  const session = { siloId: options.silo, userId: memberId, sessionDigest, memberRevision };
  const input = { ...body, ...connection, serverId, userId: memberId, expectedSequence: 0 as const };
  return { session, input, selectionRevision: selection.sequence, appendUntil: Date.now() + 600_000 };
}

function trustedRequest(request: FastifyRequest, config: AuthConfig,
  session: { sub: string; orgId: string }) {
  if (!isOrganisationSession(config, session)) return false;
  return request.method !== 'POST' || sameOrigin(request, config);
}

async function completeCallback(context: PersonalOAuthContext,
  callback: { redirectUri: string; parameters: URLSearchParams },
  reply: FastifyReply, config: AuthConfig) {
  if (callback.parameters.has('error')) {
    await cancelPersonalOAuth(context, callback);
    saveOAuthHandoff(reply, config, { ...context.handoff, cancelled: true });
  } else {
    await finishPersonalOAuth(context, callback);
  }
  return reply.redirect(`/account/tools?serverId=${context.handoff.input.serverId}`);
}

function oauthFailure(request: FastifyRequest, reply: FastifyReply, error: unknown) {
  if (error instanceof MemberAccessRefused) {
    return reply.code(403).send({ status: 'refused' });
  }
  if (error instanceof z.ZodError) return reply.code(400).send({ status: 'refused' });
  logPersonalConnectionFailure(request, error, 'connection.oauth');
  return reply.code(409).send({ status: 'unknown' });
}
