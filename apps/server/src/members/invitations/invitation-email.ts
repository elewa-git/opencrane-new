/** @file Check whether the inviter may use an address before the recipient signs in. */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { MemberRole } from '@opencrane/events-people-membership';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import {
  invitationActor, InvitationAccessUnavailable, type InvitationEmailOptions,
} from '@opencrane/people-invitations/access';
import {
  invitationEmailInputSchema, invitationEmailSchema,
} from '@opencrane/protocol-people-members';

import { memberBodyLimitBytes, memberRefused, memberUnavailable } from '../shared/member-http.ts';

const addressCheckTimeoutMs = 10_000;
/** Identify address checks in logs without including a person's email address. */
const invitationEmailCheck = 'invitation.email';

/** Register the address check used by the invitation form. */
export function registerInvitationEmail(app: FastifyInstance, config: AuthConfig,
  options?: InvitationEmailOptions)
{
  const routeOptions = { bodyLimit: memberBodyLimitBytes };
  app.post('/api/invitations/identity', routeOptions, handler);
  /** Check the session and admin permission before returning the address for confirmation. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const now = new Date();
    const session = sessionFor(request, config, now);
    if (!session)
      return memberRefused(reply, 401);
    if (request.headers.origin !== new URL(config.redirectUri).origin
      || !isOrganisationSession(config, session)) {
      return memberRefused(reply, 403);
    }
    const input = invitationEmailInputSchema.safeParse(request.body);
    if (!input.success)
      return memberRefused(reply, 400);
    if (!options)
      return memberUnavailable(reply);
    /** Stop waiting for permission checks and send one unavailable reply. */
    function expire()
    {
      if (!reply.sent)
        void memberUnavailable(reply);
    }
    const timer = setTimeout(expire, addressCheckTimeoutMs);
    try {
      if (options.silo !== options.binding.silo)
        throw new MemberAccessRefused('Wrong silo');
      const account = { issuer: config.issuerUrl, sub: session.sub };
      const caller = await invitationActor(options, account, now, request.log);
      if (reply.sent)
        return reply;
      if (!caller)
        throw new MemberAccessRefused('Active membership required');
      await readActiveMember(options.store, options.binding, caller, MemberRole.Admin);
      if (reply.sent)
        return reply;
      const result = {
        status: invitationEmailSchema.shape.status.value,
        email: input.data.email,
        message: invitationEmailSchema.shape.message.value,
      };
      return reply.send(invitationEmailSchema.parse(result));
    } catch (error) {
      if (reply.sent)
        return reply;
      if (error instanceof MemberAccessRefused) {
        return memberRefused(reply, 403);
      }
      const dependency = error instanceof InvitationAccessUnavailable ? error.dependency : undefined;
      const diagnostic = { operation: invitationEmailCheck, dependency };
      request.log.error(diagnostic, 'Invitation email check unavailable');
      return memberUnavailable(reply);
    } finally {
      clearTimeout(timer);
    }
  }
}
