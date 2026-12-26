/** @file Bind a pending sign-in to one member and browser session across the provider redirect. */
import { createEnvelopeCodec } from '@opencrane/auth/codec';
import { cookieValues, serializeCookie } from '@opencrane/auth/cookies';
import { readSessionCookie } from '@opencrane/auth/session';
import type { AuthConfig } from '@opencrane/auth/config';
import { sha256Hex } from '@opencrane/events-digest';
import { handoffSchema } from '@opencrane/tools-accounts/oauth/handoff';
import type { PersonalOAuthHandoff } from '@opencrane/tools-accounts/oauth/context';
import type { FastifyRequest, FastifyReply } from 'fastify';

const cookiePath = '/api/my/tools';

/** Restrict the handoff cookie to this application’s own OAuth settings. */
function codec(config: AuthConfig) {
  // Bind this cookie to OAuth and this app so other encrypted cookies cannot be reused here.
  const purpose = ['personal-oauth', config.issuerUrl, config.clientId, config.redirectUri];
  return createEnvelopeCodec(config.cookieSecret, purpose.join('|'), handoffSchema);
}
/** Keep the pending consent separate from the browser’s session cookie. */
function cookieName(config: AuthConfig) {
  return `${config.cookieName}-personal-oauth`;
}
/** Identify the original browser session without storing the session cookie in the handoff. */
export function oauthSessionDigest(request: FastifyRequest, config: AuthConfig) {
  const session = readSessionCookie(config, request.headers.cookie);
  if (!session) {
    throw new Error('OAuth session unavailable');
  }
  return sha256Hex(session.cookie);
}
/** Keep the encrypted sign-in attempt for ten minutes on the personal tool routes. */
export function saveOAuthHandoff(reply: FastifyReply, config: AuthConfig,
  handoff: PersonalOAuthHandoff) {
  const envelopeCodec = codec(config);
  const value = envelopeCodec.encode(handoff);
  const attributes = { path: cookiePath, secure: new URL(config.redirectUri).protocol === 'https:',
    maxAgeSeconds: 600 };
  reply.header('set-cookie', serializeCookie(cookieName(config), value, attributes));
}
/** Accept one handoff cookie bound to the same member, silo and sign-in session. */
export function readOAuthHandoff(request: FastifyRequest, config: AuthConfig,
  identity: Pick<PersonalOAuthHandoff['session'], 'siloId' | 'userId'>) {
  const cookies = cookieValues(request.headers.cookie, cookieName(config));
  if (cookies.length !== 1) {
    throw new Error('OAuth handoff unavailable');
  }
  const envelopeCodec = codec(config);
  const handoff = envelopeCodec.decode(cookies[0]!);
  // Require the original sign-in session so another member or silo cannot finish this consent.
  if (handoff.session.siloId !== identity.siloId || handoff.session.userId !== identity.userId ||
      handoff.session.sessionDigest !== oauthSessionDigest(request, config)) {
    throw new Error('OAuth handoff refused');
  }
  return handoff;
}

/**
 * Tabs share the handoff cookie, so writes must also identify the server and profile.
 * A status read can use the cookie alone.
 */
export function sameAttempt(request: Pick<FastifyRequest, 'method' | 'headers'>,
  input: Pick<PersonalOAuthHandoff['input'], 'serverId' | 'profileId'>) {
  const server = request.headers['x-opencrane-oauth-server'];
  const profile = request.headers['x-opencrane-oauth-profile'];
  if (request.method === 'GET' && server === undefined && profile === undefined) return true;
  return server === input.serverId && profile === input.profileId;
}
