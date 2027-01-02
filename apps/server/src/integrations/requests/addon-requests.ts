/** @file Check member access to add-on requests and restrict decisions to administrators. */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { sessionFor } from '@opencrane/auth-sessions/request';
import { MemberRole } from '@opencrane/events-people-membership';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { logCauseSchema } from '@opencrane/observability-sanitisation';
import { requestAddon, decideAddon } from '@opencrane/tools-addons';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people-access/member-authority';
import { isToolReviewCurrent } from '@opencrane/projections-tools-policy';
import { readAddonRequests } from '@opencrane/projections-tools-addons';
import {
  AddonRefusal,
  AddonRequestStatus,
  addonReview,
  addonSubmission,
  addonRequestsSchema,
} from '@opencrane/protocol-tools-addons';
import type {
  AddonRefusalReason,
  AddonRequestResult,
  AddonRequests,
} from '@opencrane/protocol-tools-addons/types';

import type { AddonSubmission, Catalogue } from './addon-requests.types.ts';

const requestBodyLimitBytes = 32 * 1024;
const emptyQuery = z.strictObject({});
const parameters = z.strictObject({ requestId: z.uuid() });

/** Require administrator access to review other members’ requests. */
function requiredRole(admin: boolean)
{
  return admin ? MemberRole.Admin : MemberRole.Member;
}

/** Keep member requests separate from the admin review queue. */
export function registerAddonRequests(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions, catalogue?: Catalogue)
{
  const personalMethods = ['GET', 'POST'] as const;
  const personalRoute = { method: [...personalMethods], url: addonSubmission.path,
    bodyLimit: requestBodyLimitBytes, handler: own };
  app.route(personalRoute);
  app.get(addonReview.queue, admin);
  const decisionOptions = { bodyLimit: requestBodyLimitBytes };
  app.post(addonReview.route, decisionOptions, admin);

  /** Limit each member to their own requests. */
  async function own(request: FastifyRequest, reply: FastifyReply)
  {
    return handle(request, reply, false);
  }

  /** Require admin access to read or decide requests for the organisation. */
  async function admin(request: FastifyRequest, reply: FastifyReply)
  {
    return handle(request, reply, true);
  }

  /** Check the current role before reading a command or its request id. */
  async function handle(request: FastifyRequest, reply: FastifyReply, admin: boolean)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
    {
      reply.code(401);
      return reply.send(refusal(AddonRefusal.NoSession));
    }
    if (!options)
    {
      return unavailable(reply);
    }
    if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo)
    {
      reply.code(403);
      return reply.send(refusal(AddonRefusal.WrongSilo));
    }
    if (!trustedOrigin(request, config))
    {
      reply.code(403);
      return reply.send(refusal(AddonRefusal.WrongOrigin));
    }
    try
    {
      emptyQuery.parse(request.query);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
      {
        throw new MemberAccessRefused('Active membership required');
      }
      if (request.method === 'GET')
      {
        return await listRequests(reply, options, memberId, admin, catalogue);
      }
      const role = requiredRole(admin);
      await readActiveMember(options.store, options.binding, memberId, role);
      const result = await submit(request, options, memberId, admin);
      return sendResult(request, reply, result, admin);
    }
    catch (error)
    {
      if (error instanceof MemberAccessRefused)
      {
        const reason = admin ? AddonRefusal.AdminRequired : AddonRefusal.AccessRequired;
        reply.code(403);
        return reply.send(refusal(reason));
      }
      if (error instanceof z.ZodError)
      {
        reply.code(400);
        return reply.send(refusal(AddonRefusal.InvalidInput));
      }
      const details = { err: logCauseSchema.parse(error) };
      request.log.error(details, 'Add-on requests unavailable');
      return unavailable(reply);
    }
  }
}

/** Validate only after the access check so a refusal takes priority over a malformed command. */
function submit(request: FastifyRequest, options: GroupOptions, memberId: string, admin: boolean)
{
  if (admin)
  {
    const { requestId } = parameters.parse(request.params);
    const decision = addonReview.input.parse(request.body);
    return decideAddon(options.store, options.binding, memberId, requestId, decision);
  }
  const command = addonSubmission.input.parse(request.body);
  return requestAddon(options.store, options.binding, memberId, command);
}

/** Keep the cause in the structured log and send only the public status. */
function sendResult(request: FastifyRequest, reply: FastifyReply, result: AddonSubmission,
  admin: boolean)
{
  if (result.status === AddonRequestStatus.Unavailable)
  {
    const details = { err: logCauseSchema.parse(result.cause) };
    request.log.error(details, 'Add-on request append unavailable');
  }
  const response: AddonRequestResult = { status: result.status };
  reply.code(appendStatus(result.status, admin));
  return reply.send(response);
}

/** Omit private service details when the outcome cannot be confirmed. */
function unavailable(reply: FastifyReply)
{
  const response: AddonRequestResult = { status: AddonRequestStatus.Unavailable };
  reply.code(503);
  return reply.send(response);
}

/** Check membership again after reading requests and reviewed tools. */
async function listRequests(reply: FastifyReply, options: GroupOptions,
  memberId: string, admin: boolean, catalogue?: Catalogue)
{
  const rows = await readAddonRequests(options.db, options.silo, admin ? undefined : memberId);
  const tools: AddonRequests['tools'] = [];
  if (admin && catalogue)
  {
    const servers = await catalogue.rows(options.silo);
    for (const server of servers)
    {
      const policy = await catalogue.tools(options.silo, server.serverId);
      if (isToolReviewCurrent(policy))
      {
        const tool = { serverId: server.serverId, name: server.name };
        tools.push(tool);
      }
    }
  }
  // Check membership after loading so a removed member cannot receive the list.
  const role = requiredRole(admin);
  await readActiveMember(options.store, options.binding, memberId, role);
  const page = { rows, tools };
  const response = addonRequestsSchema.parse(page);
  return reply.send(response);
}

/** Distinguish a new request from a decision on an existing request. */
function appendStatus(status: AddonSubmission['status'], admin: boolean): number
{
  if (status === AddonRequestStatus.Appended)
  {
    return admin ? 200 : 201;
  }
  if (status === AddonRequestStatus.Unavailable)
  {
    return 503;
  }
  return 409;
}

/** Require the configured website origin for every change. */
function trustedOrigin(request: FastifyRequest, config: AuthConfig): boolean
{
  if (request.method !== 'POST')
  {
    return true;
  }
  return request.headers.origin === new URL(config.redirectUri).origin;
}

/** Explain a failed check without returning private information. */
function refusal(reason: AddonRefusalReason): AddonRequestResult
{
  return { status: AddonRequestStatus.Refused, reason };
}
