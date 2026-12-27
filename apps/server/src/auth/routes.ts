/**
 * @file Connect Server’s sign-in, callback, sign-out and session routes to Auth.
 * The provider client verifies sign-in. The cookie helpers prepare the headers
 * and the session reader checks the protected contents.
 *
 * Log only fixed reasons through request.log. The logger removes code and
 * state from callback URLs and omits headers and cookies. A provider error
 * can contain credentials, so never include it in a response or log message.
 */
import { sha256Hex } from '@opencrane/events-digest';
import { closeSessionSockets } from './session-sockets.ts';
import { requireMemberSession } from '@opencrane/conversations/member-session';
import { onboardingDestination } from '@opencrane/agents-personal-onboarding-welcome/entry';
import type { OnboardingOptions } from '../onboarding/options.types.ts';
import { URL } from 'node:url';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import {
  buildLoginRedirect, buildLogoutUrl, completeLogin, OidcLoginError,
} from '@opencrane/auth-oidc';
import type { LoginRedirect } from '@opencrane/auth-oidc/types';
import {
  clearCookie, cookieValues, serializeCookie,
} from '@opencrane/auth-cookies';
import type { CookieAttributes } from '@opencrane/auth-cookies/types';
import {
  decodeFlow, encodeFlow, FlowInvalidError, FLOW_MAX_AGE_SECONDS, type FlowData, flowSchema,
} from '@opencrane/auth/flow';
import { encodeSession, readSessionCookie, type SessionData } from '@opencrane/auth/session';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sanitizeReturnTo } from '@opencrane/auth-oidc/return-to';
import { serviceLogCause } from '@opencrane/observability-sanitisation';
import { z } from 'zod';

/** Keep sign-out available when a restored installation refuses other changes. */
export const signOutPath = '/auth/logout';

function cookieAttrs(config: AuthConfig): Pick<CookieAttributes, 'httpOnly' | 'secure' | 'path'> {
  return { httpOnly: true, secure: config.cookieSecure, path: '/' };
}

function signedInCookies(config: AuthConfig, sessionCookie: string): string[] {
  const attributes = cookieAttrs(config);
  const cookies = [sessionCookie, clearCookie(config.flowCookieName, attributes)];
  if (config.legacyCookieName) {
    cookies.push(clearCookie(config.legacyCookieName, attributes));
  }
  return cookies;
}

function rejectLogin(request: FastifyRequest, reply: FastifyReply, config: AuthConfig, reason: string) {
  reply.header('set-cookie', [clearCookie(config.flowCookieName, cookieAttrs(config)), clearCookie(config.cookieName, cookieAttrs(config))]);
  if (reason === 'Sign-in details are too large for a session cookie' &&
      request.headers.accept?.includes('text/html')) {
    return reply.code(400).type('text/plain').send(reason);
  }
  if (request.headers.accept?.includes('text/html')) {
    const code = reason === 'this account belongs to a different organisation' ? 'organisation'
      : reason === 'identity provider unavailable' ? 'unavailable' : 'rejected';
    return reply.redirect(`/signin/rejected?reason=${code}`, 302);
  }
  return reply.code(400).send({ error: reason });
}

const freshSignIn = '1';
const stepUpDetails = flowSchema.shape.stepUp.unwrap();
const returnPath = z.optional(z.string());
const loginQuery = z.object({
  approval: stepUpDetails.shape.approvalId.optional(),
  fresh: z.optional(z.literal(freshSignIn)),
  // Ignore repeated destinations without relaxing the checks on approval or freshness.
  returnTo: returnPath.catch(undefined),
});

/** Route a member to their saved welcome step, falling back to home if the lookup fails. */
async function workspaceEntry(options: OnboardingOptions, config: AuthConfig,
  session: SessionData, returnTo: string, logger: FastifyRequest['log'])
{
  try {
    const member = await requireMemberSession(session, config, options, { write: false });
    const next = await onboardingDestination(member.options, member.memberId);
    if (next === 'workspace') {
      return returnTo;
    }
    if (next === 'welcome') {
      return '/welcome';
    }
    return `/welcome/${next}`;
  } catch (error) {
    const err = serviceLogCause.parse(error);
    const details = { err };
    logger.warn(details, 'Could not check welcome progress after sign-in');
    // Let the sign-in page show a refusal or wait while permissions catch up.
    return '/';
  }
}

/** Use the installation's provider and session settings for this Server. */
export function registerAuthRoutes(app: FastifyInstance, config: AuthConfig,
  onboarding?: OnboardingOptions): void
{
  app.get('/auth/login', beginSignIn);
  app.get('/auth/callback', finishSignIn);

  /** Bind the browser's destination and any request for recent sign-in to the flow cookie. */
  async function beginSignIn(request: FastifyRequest, reply: FastifyReply)
  {
    const login = loginQuery.safeParse(request.query);
    if (!login.success) {
      const refusal = { error: 'Invalid sign-in request' };
      reply.code(400);
      return reply.send(refusal);
    }
    const { approval, fresh } = login.data;
    const returnTo = sanitizeReturnTo(login.data.returnTo);
    let stepUp: FlowData['stepUp'];
    if (approval) {
      const selected = readSessionCookie(config, request.headers.cookie);
      if (!selected) {
        const refusal = { error: 'No session' };
        reply.code(401);
        return reply.send(refusal);
      }
      const { session, cookie } = selected;
      stepUp = { approvalId: approval, sub: session.sub, sessionDigest: sha256Hex(cookie) };
    }
    const requireFreshAuthentication = stepUp !== undefined || fresh === freshSignIn;
    let redirect: LoginRedirect;
    try {
      redirect = await buildLoginRedirect(config, requireFreshAuthentication);
    } catch {
      return rejectLogin(request, reply, config, 'identity provider unavailable');
    }
    const flowCookie = encodeFlow(config, {
      ...(stepUp ? { stepUp } : {}),
      state: redirect.state,
      nonce: redirect.nonce,
      codeVerifier: redirect.codeVerifier,
      returnTo,
      createdAt: Math.floor(Date.now() / 1000),
    });

    const attributes = { ...cookieAttrs(config), maxAgeSeconds: FLOW_MAX_AGE_SECONDS };
    const header = serializeCookie(config.flowCookieName, flowCookie, attributes);
    reply.header('set-cookie', header);
    reply.redirect(redirect.url, 302);
  }

  /** Confirm the returning browser and issue its session before choosing a destination. */
  async function finishSignIn(request: FastifyRequest, reply: FastifyReply)
  {
    const flowCookies = cookieValues(request.headers.cookie, config.flowCookieName);
    const flowCookie = flowCookies.at(-1);
    if (!flowCookie) {
      request.log.warn('sign-in callback refused: no login is in progress');
      return rejectLogin(request, reply, config, 'no login is in progress');
    }

    let flow: FlowData;
    try {
      flow = decodeFlow(config, flowCookie);
    } catch (err) {
      const reason = err instanceof FlowInvalidError ? err.message : 'invalid login state';
      request.log.warn(`sign-in callback refused: ${reason}`);
      return rejectLogin(request, reply, config, reason);
    }

    // The query carries `state`, which authorizationCodeGrant checks below;
    // a request URL with a mismatched state fails there, not here.
    const currentUrl = new URL(request.url, config.redirectUri);

    let result: Awaited<ReturnType<typeof completeLogin>>;
    try {
      result = await completeLogin(config, currentUrl, flow);
    } catch (err) {
      const reason = err instanceof OidcLoginError ? err.message : 'login failed';
      request.log.warn(`sign-in failed: ${reason}`);
      return rejectLogin(request, reply, config, reason);
    }

    if (flow.stepUp) {
      const previous = readSessionCookie(config, request.headers.cookie);
      if (!previous || !validStepUp(previous.session, result.session, flow.stepUp,
        sha256Hex(previous.cookie))) {
        return rejectLogin(request, reply, config, 'Recent sign-in for the same requester is required');
      }
      result.session.stepUpApproval = flow.stepUp.approvalId;
    }
    let sessionCookieHeader: string;
    try {
      const sessionCookie = encodeSession(config, result.session);
      const attributes = { ...cookieAttrs(config), maxAgeSeconds: config.sessionMaxAgeSeconds };
      sessionCookieHeader = serializeCookie(config.cookieName, sessionCookie, attributes);
    } catch {
      return rejectLogin(request, reply, config, 'Invalid sign-in session details');
    }
    // Stay below browser cookie limits, including the name and attributes.
    if (Buffer.byteLength(sessionCookieHeader, 'utf8') > 3800) {
      return rejectLogin(request, reply, config,
        'Sign-in details are too large for a session cookie');
    }
    reply.header('set-cookie', signedInCookies(config, sessionCookieHeader));
    request.log.info('sign-in completed');
    let destination = flow.returnTo;
    // Keep invitation acceptance and approval step-up on their own return paths.
    const path = new URL(flow.returnTo, config.redirectUri).pathname;
    const workspace = path === '/workspace' || path.startsWith('/workspace/');
    if (onboarding && !flow.stepUp && workspace) {
      destination = await workspaceEntry(onboarding, config, result.session, flow.returnTo,
        request.log);
    }
    reply.redirect(destination, 302);
  }

  app.post(signOutPath, async (request, reply) => {
    if (request.headers.origin !== new URL(config.redirectUri).origin) {
      return reply.code(403).send({ error: 'wrong origin' });
    }
    const selected = readSessionCookie(config, request.headers.cookie);
    if (!selected) {
      return reply.code(401).send({ error: 'no session' });
    }
    const { session, cookie } = selected;
    if (!isOrganisationSession(config, session)) {
      return reply.code(403).send({ error: 'wrong organisation' });
    }
    // End live delivery before waiting for the identity provider.
    closeSessionSockets(app.server, cookie);
    // Keep the token in the navigation header; never put it in a response body.
    const address = await buildLogoutUrl(config, session.idToken);
    const provider = z.url({ protocol: /^https?$/u }).safeParse(address);
    if (address !== null && !provider.success) {
      request.log.warn('the identity provider logout address is not an http(s) address, so none was sent');
    }
    reply.header('set-cookie', clearCookie(config.cookieName, cookieAttrs(config)));
    reply.header('cache-control', 'no-store');
    request.log.info({ providerLogout: provider.success }, 'signed out');
    if (provider.success) return reply.code(303).header('location', provider.data).send();
    return reply.type('text/plain').send('You are signed out of OpenCrane. Your identity provider session could not be ended.');
  });

  app.get('/auth/me', async (request, reply) => {
    const selected = readSessionCookie(config, request.headers.cookie);
    if (!selected || !isOrganisationSession(config, selected.session)) {
      return reply.send({ authenticated: false, user: null });
    }
    const { sub, orgId, roles, authTime, exp, name } = selected.session;
    return reply.send({ authenticated: true, user: { sub, orgId, roles, authTime, exp, name } });
  });
}

function validStepUp(previous: SessionData, current: SessionData, step: { sub: string; sessionDigest: string }, digest: string) {
  const age = Date.now() / 1000 - current.authTime;
  return digest === step.sessionDigest && previous.sub === step.sub && current.sub === step.sub &&
    current.orgId === previous.orgId && current.authTime > 0 && age >= 0 && age <= 300;
}
