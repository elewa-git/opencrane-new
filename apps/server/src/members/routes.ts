/** @file Handle requests to join the organisation using a saved invitation. */

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import {
  isOrganisationSession,
  type AuthConfig,
} from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import type { Query } from '@opencrane/projections/db';
import { joinMember, type JoinStore } from '@opencrane/people-invitations/join';
import { joinInputSchema } from '@opencrane/people-invitations/join-request';
import type { JoinResult } from '@opencrane/people-invitations/models/join-result';

/** Supply the records needed to accept an invitation or claim a new installation. */
export interface MembershipOptions {
  /** Add members only to this customer installation. */
  silo: string;
  /** Read invitations and save the new membership. */
  store: JoinStore;
  /** Check that an identity is not already in use. Email invitations need this to be accepted. */
  db?: Query;
  /** Replace the system clock in tests. */
  now?: () => Date;
}

/** Accept an invitation after checking the browser session and the target organisation. */
export function registerMemberRoutes(app: FastifyInstance, config: AuthConfig, options?: MembershipOptions): void {
  const routeOptions = { bodyLimit: 1024 };
  app.post('/members/join', routeOptions, acceptInvitation);
  async function acceptInvitation(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const now = options?.now ?? currentTime;
    function send(code: number, result: JoinResult) {
      return reply.code(code).send(result);
    }
    const session = sessionFor(request, config, now());
    if (!session) return send(401, { status: 'refused', reason: 'no_session' });
    if (request.headers.origin !== new URL(config.redirectUri).origin) {
      return send(403, { status: 'refused', reason: 'wrong_origin' });
    }
    if (!options?.silo || !config.expectedOrgId) return send(503, { status: 'unavailable' });
    if (!isOrganisationSession(config, session) || session.orgId !== config.expectedOrgId) {
      return send(403, { status: 'refused', reason: 'wrong_silo' });
    }
    const input = joinInputSchema.safeParse(request.body);
    if (!input.success) return send(400, { status: 'refused', reason: 'invalid_request' });
    const context = {
      silo: options.silo, issuer: config.issuerUrl, sub: session.sub,
      email: session.email, emailVerified: session.emailVerified,
      authTime: session.authTime,
    };
    const result = await joinMember(options.store, input.data, context, now, options.db);
    if (result.status === 'unavailable') {
      // Keep upstream errors inside the command boundary: they can contain credentials.
      request.log.error({ operation: 'member.joined' }, 'member join unavailable');
      return send(503, { status: 'unavailable' });
    }
    if (result.status === 'refused' && !['wrong_silo', 'invalid_history',
      'command_id_reused'].includes(result.reason)) {
      const recorded = result.recorded ?? false;
      const response = { ...result, recorded };
      return send(statusForJoin(result), response);
    }
    return send(statusForJoin(result), result);
  }
}

function statusForJoin(result: JoinResult): number {
  if (result.status !== 'refused') {
    return 200;
  }
  const accessReasons = ['inviter_authority_ended', 'access_removed'];
  if (accessReasons.includes(result.reason)) {
    return 403;
  }
  return 409;
}

function currentTime() {
  return new Date();
}
