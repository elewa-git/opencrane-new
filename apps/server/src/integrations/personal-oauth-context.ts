import { createEnvelopeCodec, cookieValues, readSessionCookie, serializeCookie,
  type AuthConfig } from '@opencrane/auth';
import { sha256Hex } from '@opencrane/events/digest';
import { personalOAuthInputSchema, personalOAuthSessionSchema } from '@opencrane/models';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { GroupOptions, PersonalOAuthDependencies } from '../members/group-routes.ts';

const handoffSchema = z.strictObject({ session: personalOAuthSessionSchema,
  input: personalOAuthInputSchema, selectionRevision: z.int().nonnegative(),
  appendUntil: z.int().positive(), cancelled: z.boolean().optional() });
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
  const purpose = ['personal-oauth', config.issuerUrl, config.clientId, config.redirectUri];
  return createEnvelopeCodec(config.cookieSecret, purpose.join('|'), handoffSchema);
}
function cookieName(config: AuthConfig) {
  return `${config.cookieName}-personal-oauth`;
}
export function oauthSessionDigest(request: FastifyRequest, config: AuthConfig) {
  const session = readSessionCookie(config, request.headers.cookie);
  if (!session) throw new Error('OAuth session unavailable');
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
  if (cookies.length !== 1) throw new Error('OAuth handoff unavailable');
  const envelopeCodec = codec(config);
  const handoff = envelopeCodec.decode(cookies[0]!);
  if (handoff.session.siloId !== identity.siloId || handoff.session.userId !== identity.userId ||
      handoff.session.sessionDigest !== oauthSessionDigest(request, config)) {
    throw new Error('OAuth handoff refused');
  }
  return handoff;
}
