import { createEnvelopeCodec, cookieValues, readSessionCookie, serializeCookie,
  type AuthConfig } from '@opencrane/auth';
import { sha256Hex } from '@opencrane/events/digest';
import { personalOAuthInputSchema, personalOAuthSessionSchema } from '@opencrane/models';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { GroupOptions, PersonalOAuthDependencies } from '../members/group-routes.ts';

const handoffSchema = z.strictObject({ session: personalOAuthSessionSchema,
  input: personalOAuthInputSchema, selectionRevision: z.int().nonnegative(),
  cancelled: z.boolean().optional() });
export type PersonalOAuthHandoff = z.infer<typeof handoffSchema>;
export interface PersonalOAuthCallback {
  redirectUri: string;
  parameters: URLSearchParams;
}
export interface PersonalOAuthContext {
  options: GroupOptions;
  dependencies: PersonalOAuthDependencies;
  loadConfiguration: (serverId: string) => Promise<unknown>;
  handoff: PersonalOAuthHandoff;
}
export const personalOAuthCallbackPath = '/api/my/tools/oauth/callback';
const cookiePath = '/api/my/tools';

function codec(config: AuthConfig) {
  // Bind this cookie to OAuth and this app so other encrypted cookies cannot be reused here.
  const purpose = ['personal-oauth', config.issuerUrl, config.clientId, config.redirectUri];
  return createEnvelopeCodec(config.cookieSecret, purpose.join('|'), handoffSchema);
}
function cookieName(config: AuthConfig) {
  return `${config.cookieName}-personal-oauth`;
}
export function oauthSessionDigest(request: FastifyRequest, config: AuthConfig) {
  const session = readSessionCookie(config, request.headers.cookie);
  if (!session) {
    throw new Error('OAuth session unavailable');
  }
  return sha256Hex(session.cookie);
}
export function saveOAuthHandoff(reply: FastifyReply, config: AuthConfig,
  handoff: PersonalOAuthHandoff) {
  const envelopeCodec = codec(config);
  const value = envelopeCodec.encode(handoff);
  const attributes = { path: cookiePath, secure: new URL(config.redirectUri).protocol === 'https:',
    maxAgeSeconds: 600 };
  reply.header('set-cookie', serializeCookie(cookieName(config), value, attributes));
}
export function readOAuthHandoff(request: FastifyRequest, config: AuthConfig,
  identity: { siloId: string; userId: string }) {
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

// The sealed cookie is shared by tabs. Never resume a sign-in on the
// strength of that cookie alone, even if both accounts belong to one person.
export function sameAttempt(request: Pick<FastifyRequest, 'method' | 'headers'>,
  input: { serverId: string; profileId: string }) {
  const server = request.headers['x-opencrane-oauth-server'];
  const profile = request.headers['x-opencrane-oauth-profile'];
  if (request.method === 'GET' && server === undefined && profile === undefined) return true;
  return server === input.serverId && profile === input.profileId;
}
