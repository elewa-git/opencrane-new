/** @file Check the session, member and request origin for routes that act on a member's behalf. */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from '@opencrane/auth/config';
import { requireMemberSession } from '@opencrane/conversations-participation/member-session';
import type { MemberOptions, MemberChecks } from '@opencrane/conversations-participation/member-session';
import { sessionFor } from '@opencrane/auth-sessions/request';

/** Detect a request sent by another website, which must never change anything. */
export function sameOrigin(request: Pick<FastifyRequest, 'headers'>, config: AuthConfig) {
  const expectedOrigin = new URL(config.redirectUri).origin;
  return request.headers.origin === expectedOrigin;
}

/**
 * Find the signed-in member and check that this request may continue. Reads are checked once here.
 * Commands open their short write check after loading history.
 */
export async function requireMember<Options extends MemberOptions>(
  request: FastifyRequest, reply: FastifyReply, config: AuthConfig,
  options: Options | undefined, checks: MemberChecks,
) {
  reply.header('cache-control', 'no-store');
  const session = sessionFor(request, config, new Date());
  const originAllowed = !checks.write || sameOrigin(request, config);
  return requireMemberSession(session, config, options, checks, originAllowed);
}
