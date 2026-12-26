/** @file Handle consent, provider redirects and completion for a member linking a tool. */
import {
  personalOAuthConsentCommandSchema as startSchema,
} from '@opencrane/protocol/personal-connections';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { readConnectionSelection, requirePersonalConnectionAccess }
  from '@opencrane/models/connection-selection';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people/member-authority';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth/request-session';
import { sameOrigin } from '../../members/guard.ts';
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
} from './personal-connection-failure.ts';
import { integrationFailureSchema, invalidBody } from '../integration-failure.ts';
import { beginPersonalOAuth, finishPersonalOAuth, personalOAuthStatus, cancelPersonalOAuth }
  from '@opencrane/tools-accounts/oauth/actions';
import { personalOAuthCallbackPath } from '@opencrane/tools-accounts/oauth/callback';
import { sameAttempt, oauthSessionDigest, readOAuthHandoff, saveOAuthHandoff }
  from './personal-oauth-context.ts';
import type { PersonalOAuthContext, PersonalOAuthCallback }
  from '@opencrane/tools-accounts/oauth/context';

const parametersSchema = z.strictObject({ serverId: recordIdSchema });
const emptySchema = z.strictObject({});
const refusedReply = { status: 'refused' } as const;
const unavailableReply = { status: 'unavailable' } as const;
const unknownReply = { status: 'unknown' } as const;
const cancelledReply = { status: 'cancelled' } as const;

/** Separate consent, callback and completion so a status read cannot finish a sign-in. */
export function registerPersonalOAuthRoutes(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions) {
  const postOptions = { bodyLimit: 2048, errorHandler: invalidBody };
  app.post('/api/my/tools/:serverId/oauth/consent', postOptions, handler);
  const callbackOptions = { exposeHeadRoute: false };
  app.get(personalOAuthCallbackPath, callbackOptions, handler);
  app.get('/api/my/tools/oauth/completion', handler);
  app.post('/api/my/tools/oauth/completion', postOptions, handler);

  /** Validate the organisation session and request origin before using an OAuth handoff. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    reply.header('referrer-policy', 'no-referrer');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return failedSignIn(request, reply, 401, refusedReply);
    }
    if (!trustedRequest(request, config, session)) {
      return failedSignIn(request, reply, 403, refusedReply);
    }
    if (!options) {
      return failedSignIn(request, reply, 503, unavailableReply);
    }
    if (options.silo !== options.binding.silo) {
      return failedSignIn(request, reply, 403, refusedReply);
    }
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        throw new MemberAccessRefused('Active membership required');
      }
      if (!options.personalOAuth || !options.loadOAuthConfiguration) {
        return failedSignIn(request, reply, 503, unavailableReply);
      }
      const dependencies = options.personalOAuth;
      const loadConfiguration = options.loadOAuthConfiguration;
      const identity = { siloId: options.silo, userId: memberId };
      const redirectUri = new URL(personalOAuthCallbackPath, config.redirectUri).href;
      if (request.routeOptions.url?.endsWith('/consent')) {
        const handoff = await prepareHandoff(request, config, options, memberId);
        const context = { options, dependencies, loadConfiguration, handoff };
        const started = await beginPersonalOAuth(context, redirectUri);
        saveOAuthHandoff(reply, config, handoff);
        const consent = { consentUrl: started.consentUrl, scopes: started.scopes };
        return reply.send(consent);
      }
      const handoff = readOAuthHandoff(request, config, identity);
      const context: PersonalOAuthContext = { options, dependencies, loadConfiguration, handoff };
      if (request.routeOptions.url === personalOAuthCallbackPath) {
        const url = new URL(request.raw.url!, config.redirectUri);
        const callback = { redirectUri, parameters: url.searchParams };
        return await completeCallback(context, callback, reply, config);
      }
      return await completeSignIn(request, reply, context);
    } catch (error) {
      return oauthFailure(request, reply, error);
    }
  }
}

/** Check the selected attempt before reporting its status or saving its result. */
async function completeSignIn(request: FastifyRequest, reply: FastifyReply, context: PersonalOAuthContext) {
  const { handoff, options } = context;
  emptySchema.parse(request.query);
  if (request.method === 'POST') {
    emptySchema.parse(request.body);
  }
  if (!sameAttempt(request, handoff.input)) {
    return reply.code(412).send(unknownReply);
  }
  if (handoff.cancelled) {
    await readActiveMember(options.store, options.binding, handoff.input.userId);
    return reply.send(cancelledReply);
  }
  if (request.method === 'POST') {
    return reply.send(await finishPersonalOAuth(context));
  }
  return reply.send(await personalOAuthStatus(context));
}

/** Bind the consent request to this member, tool profile and account selection. */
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
  return { session, input, selectionRevision: selection.sequence };
}

/** Require an organisation session and reject a submitted change from another site. */
function trustedRequest(request: FastifyRequest, config: AuthConfig,
  session: Parameters<typeof isOrganisationSession>[1]) {
  if (!isOrganisationSession(config, session)) {
    return false;
  }
  return request.method !== 'POST' || sameOrigin(request, config);
}

/** Record a cancellation or pass the provider reply to the pending attempt. */
async function completeCallback(context: PersonalOAuthContext,
  callback: PersonalOAuthCallback,
  reply: FastifyReply, config: AuthConfig) {
  if (callback.parameters.has('error')) {
    await cancelPersonalOAuth(context, callback);
    const cancelledHandoff = { ...context.handoff, cancelled: true };
    saveOAuthHandoff(reply, config, cancelledHandoff);
  } else {
    await finishPersonalOAuth(context, callback);
  }
  return reply.redirect(`/account/tools?serverId=${context.handoff.input.serverId}`);
}

/** Send browsers to a fixed recovery page and give API clients the refusal status. */
function failedSignIn(request: FastifyRequest, reply: FastifyReply, status: number,
  result: typeof unknownReply | typeof unavailableReply | typeof refusedReply) {
  // A browser returning from the provider needs a way back. Never copy query
  // parameters, a provider-supplied URL or callback details into the destination.
  if (request.routeOptions.url === personalOAuthCallbackPath &&
      request.headers['sec-fetch-mode'] === 'navigate') {
    return reply.redirect('/account/tools?signIn=unconfirmed');
  }
  return reply.code(status).send(result);
}

/** Keep provider errors private while distinguishing lost access from invalid input. */
function oauthFailure(request: FastifyRequest, reply: FastifyReply, error: unknown) {
  if (error instanceof MemberAccessRefused) {
    return failedSignIn(request, reply, 403, refusedReply);
  }
  if (error instanceof z.ZodError) {
    return failedSignIn(request, reply, 400, refusedReply);
  }
  const failure = integrationFailureSchema.parse(error);
  logPersonalConnectionFailure(request, failure, ConnectionOperation.OAuth);
  return failedSignIn(request, reply, 409, unknownReply);
}
