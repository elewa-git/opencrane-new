import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from '@opencrane/auth';
import { requireMemberSession } from '@opencrane/conversations/member-session';
import type { MemberOptions, MemberChecks } from '@opencrane/conversations/member-session';
import { sessionFor } from '@opencrane/auth/request-session';

export { idSchema, MemberRefusal } from '@opencrane/people';

export function sameOrigin(request: Pick<FastifyRequest, 'headers'>, config: AuthConfig) {
  const expectedOrigin = new URL(config.redirectUri).origin;
  return request.headers.origin === expectedOrigin;
}

// Check reads once here. Commands open their short write check after loading history.
export async function requireMember<Options extends MemberOptions>(
  request: FastifyRequest, reply: FastifyReply, config: AuthConfig,
  options: Options | undefined, checks: MemberChecks,
) {
  reply.header('cache-control', 'no-store');
  const session = sessionFor(request, config, new Date());
  const originAllowed = !checks.write || sameOrigin(request, config);
  return requireMemberSession(session, config, options, checks, originAllowed);
}
