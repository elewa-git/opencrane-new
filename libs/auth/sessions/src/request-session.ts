/** @file Read the browser session for a request before a route checks membership. */

import type { FastifyRequest } from 'fastify';
import type { AuthConfig } from '@opencrane/auth/config';
import { readSessionCookie } from './session.ts';

/** Select the valid cookie at the supplied time. The caller still checks access and Origin. */
export function sessionFor(request: FastifyRequest, config: AuthConfig, now: Date) {
  return readSessionCookie(config, request.headers.cookie, now)?.session;
}
