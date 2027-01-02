/** @file Handle invitation commands and let an inviter recover the result of a request. */
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { sessionFor } from '@opencrane/auth-sessions/request';
import {
  MemberEvent, MemberOperation, MemberRefusal,
} from '@opencrane/events-people-membership/records';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { recordMemberRefusal } from '@opencrane/people-invitations/refusals';
import {
  invitationActor, InvitationAccessUnavailable, type InvitationAccount, type InvitationEmailOptions,
} from '@opencrane/people-invitations/access';
import {
  invitationCommand, invitationStatus, invitationChange,
} from '@opencrane/people-invitations';
import { InvitationConflict } from '@opencrane/people-invitations/saved-invitation';
import {
  invitationCommandSchema, invitationStatusParamsSchema, MemberChangeResult,
} from '@opencrane/protocol-people-members';

import { memberBodyLimitBytes, memberRefused, memberUnavailable } from '../shared/member-http.ts';
import type { InvitationAttempt } from './invitation.types.ts';

const invitationTimeoutMs = 15_000;
const invitationDetails = '/api/invitations/:memberId/command-changes/:commandId';

/** Identify invitation failures that must not create another refusal record. */
const InvitationRequestFailure = {
  /** The caller must sign in before attempting a command or reading its receipt. */
  NoSession: 'no_session',
  /** The session or the browser origin belongs to a different organisation. */
  WrongSource: 'wrong_origin_or_organisation',
  /** The command or receipt address does not meet the invitation contract. */
  InvalidInput: 'invalid_request',
  /** The command ID already identifies a different invitation. */
  ReusedCommandId: 'command_id_reused',
} as const;

/** Register the invitation command and both ways to look up its receipt. */
export function registerInvitations(app: FastifyInstance, config: AuthConfig,
  options?: InvitationEmailOptions)
{
  const routeOptions = { bodyLimit: memberBodyLimitBytes, errorHandler: requestError };
  const now = options?.now ?? currentTime;
  app.post('/api/invitations', routeOptions, handler);
  app.get('/api/invitations/:memberId/changes/:commandId', handler);
  // Keep invitation details separate because member changes serves role receipts.
  app.get(invitationDetails, handler);
  /** Verify the organisation and inviter before sending a command or reading its result. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, now());
    if (!session)
      return memberRefused(reply, 401, InvitationRequestFailure.NoSession);
    if (!trustedRequest(request, config, session)) {
      return memberRefused(reply, 403, InvitationRequestFailure.WrongSource);
    }
    if (!options)
      return memberUnavailable(reply);
    /** Send one unavailable reply if resolving the inviter takes too long. */
    function expire()
    {
      if (!reply.sent)
        void memberUnavailable(reply);
    }
    const timer = setTimeout(expire, invitationTimeoutMs);
    let actor: string | undefined;
    const input = invitationCommandSchema.safeParse(request.body);
    try {
      if (options.silo !== options.binding.silo)
        throw new MemberAccessRefused('Wrong silo');
      const account = { issuer: config.issuerUrl, sub: session.sub };
      actor = await resolveActor(options, account, request, input.success, now);
      if (reply.sent) {
        return reply;
      }
      if (!actor)
        throw new MemberAccessRefused('Active membership required');
      let result: Awaited<ReturnType<typeof invitationCommand | typeof readInvitationStatus>>;
      if (request.method === 'POST') {
        if (!input.success)
          return invalidBody(reply);
        const db = invitationDatabase(options);
        result = await invitationCommand(
          options.store, options.binding, actor, input.data, db, now);
      } else {
        const parsedParams = invitationStatusParamsSchema.safeParse(request.params);
        if (!parsedParams.success)
          return invalidBody(reply);
        const params = parsedParams.data;
        const full = request.routeOptions.url === invitationDetails;
        result = await readInvitationStatus(options, actor, params, config.redirectUri, full);
      }
      if (reply.sent) {
        return reply;
      }
      const status = result.status === MemberChangeResult.NotFound ? 404 : 200;
      reply.code(status);
      return reply.send(result);
    } catch (error) {
      if (reply.sent)
        return reply;
      const attempt = { options, actor, input, time: now() };
      const failure = error instanceof Error ? error : undefined;
      return invitationFailure(failure, request, reply, attempt);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Wait for recent admission only on a valid command from the invitation form. */
function resolveActor(options: InvitationEmailOptions, account: InvitationAccount,
  request: FastifyRequest, validBody: boolean, now: () => Date)
{
  if (request.method === 'POST' && validBody) {
    return invitationActor(options, account, now(), request.log);
  }
  return options.feed.memberId(options.silo, account.issuer, account.sub);
}

/** Require the member read tables for a command or a receipt with full invitation details. */
function invitationDatabase(options: InvitationEmailOptions)
{
  if (!options.db)
    throw new Error('Member projection unavailable');
  return options.db;
}

/** Read the saved outcome or include invitation details for an authorised caller. */
async function readInvitationStatus(options: InvitationEmailOptions, actor: string,
  params: ReturnType<typeof invitationStatusParamsSchema.parse>,
  redirectUri: string, full: boolean)
{
  if (!full) {
    return invitationStatus(options.store, options.binding,
      actor, params.memberId, params.commandId);
  }
  const db = invitationDatabase(options);
  const origin = new URL(redirectUri).origin;
  return invitationChange(options.store, options.binding,
    actor, params.memberId, params.commandId, db, origin);
}

/** Record a refusal only for an identified actor and a valid command in this silo. */
async function invitationFailure(error: Error | undefined, request: FastifyRequest,
  reply: FastifyReply, attempt: InvitationAttempt)
{
  const { options, actor, input, time } = attempt;
  let reason: string | undefined;
  if (error instanceof MemberAccessRefused) {
    reason = MemberRefusal.AccessRefused;
  } else if (error instanceof InvitationConflict
    && error.message !== InvitationRequestFailure.ReusedCommandId) {
    reason = error.message;
  }
  if (request.method !== 'POST' || !actor || !input.success
    || options.silo !== options.binding.silo || !reason) {
    return commandError(error, request, reply);
  }
  const recorded = await recordMemberRefusal(options.store, options.silo,
    actor, MemberOperation.Invite, input.data, reason, time);
  if (reply.sent) {
    return reply;
  }
  const code = error instanceof MemberAccessRefused ? 403 : 409;
  const response = { status: MemberChangeResult.Refused, reason, recorded };
  reply.code(code);
  return reply.send(response);
}

/** Require the configured organisation and check the browser origin before a write. */
function trustedRequest(request: FastifyRequest, config: AuthConfig,
  session: SessionData)
{
  if (!isOrganisationSession(config, session) || session.orgId !== config.expectedOrgId) {
    return false;
  }
  if (request.method !== 'POST') {
    return true;
  }
  return request.headers.origin === new URL(config.redirectUri).origin;
}

/** Reject invalid invitation input without caching the response or exposing its contents. */
function invalidBody(reply: FastifyReply)
{
  reply.header('cache-control', 'no-store');
  return memberRefused(reply, 400, InvitationRequestFailure.InvalidInput);
}

/** Use the current time when the host has supplied no clock. */
function currentTime()
{
  return new Date();
}

/** Separate malformed request bodies from service failures in Fastify. */
function requestError(error: FastifyError, request: FastifyRequest, reply: FastifyReply)
{
  const bodyErrors = [
    'FST_ERR_CTP_BODY_TOO_LARGE',
    'FST_ERR_CTP_INVALID_JSON_BODY',
    'FST_ERR_CTP_EMPTY_JSON_BODY',
    'FST_ERR_CTP_INVALID_MEDIA_TYPE',
  ];
  if (bodyErrors.includes(error.code)) {
    return invalidBody(reply);
  }
  const diagnostic = { operation: MemberEvent.Invited };
  request.log.error(diagnostic, 'Invitation request unavailable');
  reply.header('cache-control', 'no-store');
  return memberUnavailable(reply);
}

/** Return a safe conflict or refusal and log only the failing dependency on outages. */
function commandError(error: Error | undefined, request: FastifyRequest, reply: FastifyReply)
{
  if (error instanceof MemberAccessRefused) {
    return memberRefused(reply, 403, MemberRefusal.AccessRefused);
  }
  if (error instanceof InvitationConflict) {
    return memberRefused(reply, 409, error.message);
  }
  const dependency = error instanceof InvitationAccessUnavailable ? error.dependency : undefined;
  const diagnostic = { operation: MemberEvent.Invited, dependency };
  request.log.error(diagnostic, 'Invitation command unavailable');
  return memberUnavailable(reply);
}
