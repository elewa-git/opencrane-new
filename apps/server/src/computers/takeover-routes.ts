/** @file Read desktop control status and accept requests only when Server enables them. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

import type {
  FastifyInstance, FastifyReply, FastifyRequest, RegisterOptions, RouteOptions,
} from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { ControlConflict, RequesterOnly } from '@opencrane/computers-control/errors';
import { requestControl } from '@opencrane/computers-control/request';
import { controlStatus } from '@opencrane/computers-control/status';
import { isChatRefused, ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { TakeoverRefusal } from '@opencrane/events-computers-control/control';
import { recordIdSchema } from '@opencrane/events-fields/ids';

import type { ChatOptions } from '../chat/options.ts';

const takeoverPath = '/api/conversations/:conversationId/takeover';
const maximumBodyBytes = 8_192;
const jsonMedia = 'application/json';
const csrfHeader = 'x-csrf-token';
const csrfPurpose = 'takeover';
const csrfPattern = /^[a-f0-9]{64}$/u;
const accessRefused = 'access_refused';

/** Keep private control failures separate from the status of a saved request. */
const ControlReply = {
  /** The caller may not take control or view this conversation. */
  Refused: 'refused',
  /** The request failed input validation. */
  InvalidRequest: 'invalid_request',
  /** The saved state prevents this change. */
  Conflict: 'conflict',
  /** Requests are disabled or a needed service did not confirm the operation. */
  Unavailable: 'unavailable',
} as const;

const id = recordIdSchema;
const params = z.object({ conversationId: id });
const integer = z.int();
const bodyFields = z.object({
  commandId: id,
  requesterEventId: id,
  generation: integer.positive(),
});
const body = bodyFields.strict();
const requestText = z.string();

/** Leave requests off by default while allowing authorised members to read control status. */
export function registerTakeoverRoutes(app: FastifyInstance, config: AuthConfig,
  options?: ChatOptions, requestsEnabled = false)
{
  /** Delay JSON validation until the session, origin and token have been checked. */
  function register(scope: FastifyInstance, _options: RegisterOptions, done: () => void)
  {
    /** Preserve the submitted body until the route is ready to validate it. */
    function rawBody(_request: FastifyRequest, value: string | Buffer,
      parsed: (error: Error | null, value?: string | Buffer) => void)
    {
      parsed(null, value);
    }

    scope.removeContentTypeParser(jsonMedia);
    const parser = { parseAs: 'string' as const };
    scope.addContentTypeParser(jsonMedia, parser, rawBody);
    const route: RouteOptions = {
      method: ['GET', 'POST'],
      url: takeoverPath,
      bodyLimit: maximumBodyBytes,
      handler,
    };
    scope.route(route);
    done();
  }

  /** Bind the request to this signed-in member and this conversation before looking up access. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
      return refuse(reply, 401);
    if (!options || !config.expectedOrgId)
      return unavailable(reply);
    if (options.silo !== options.binding.silo || !isOrganisationSession(config, session))
      return refuse(reply, 403);

    try {
      const { conversationId } = params.parse(request.params);
      const hmac = createHmac('sha256', config.cookieSecret);
      const fields = [csrfPurpose, request.headers.cookie, conversationId];
      hmac.update(JSON.stringify(fields));
      const csrf = hmac.digest('hex');
      let input: z.infer<typeof body> | undefined;
      if (request.method === 'POST') {
        const origin = new URL(config.redirectUri).origin;
        if (request.headers.origin !== origin || !validCsrf(request.headers[csrfHeader], csrf))
          throw new ChatRefused();
        const text = requestText.parse(request.body);
        input = body.parse(JSON.parse(text));
        if (!requestsEnabled)
          return unavailable(reply);
      }
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
        throw new ChatRefused();
      if (input) {
        const command = { ...input, conversationId };
        const saved = await requestControl(options, memberId, command);
        reply.code(202);
        const accepted = {
          status: saved.phase,
          controlPosition: saved.position,
          commandId: saved.commandId,
        };
        return reply.send(accepted);
      }
      const status = await controlStatus(options, memberId, conversationId, requestsEnabled);
      const response = { ...status, csrf, serverTime: new Date().toISOString() };
      return reply.send(response);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error('Desktop control request failed', { cause });
      return routeError(reply, error);
    }
  }

  void app.register(register);
}

/** Hide the reason until the caller has a valid session in this organisation. */
function refuse(reply: FastifyReply, code: 401 | 403)
{
  reply.code(code);
  const refusal = { status: ControlReply.Refused };
  return reply.send(refusal);
}

/** Give disabled requests and service failures the same reply without exposing private data. */
function unavailable(reply: FastifyReply)
{
  reply.code(503);
  const result = { status: ControlReply.Unavailable };
  return reply.send(result);
}

/** Classify only recognised errors, preserving the requester distinction for the signed-in member. */
function routeError(reply: FastifyReply, error: Error)
{
  const malformed: boolean = error instanceof z.ZodError || error instanceof SyntaxError;
  if (malformed) {
    reply.code(400);
    const invalid = { status: ControlReply.InvalidRequest };
    return reply.send(invalid);
  }
  const refused: boolean = isChatRefused(error);
  if (refused) {
    const reason = error instanceof RequesterOnly ? TakeoverRefusal.RequesterOnly : accessRefused;
    reply.code(403);
    const refusal = { status: ControlReply.Refused, reason };
    return reply.send(refusal);
  }
  if (error instanceof ControlConflict) {
    reply.code(409);
    const conflict = { status: ControlReply.Conflict };
    return reply.send(conflict);
  }
  return unavailable(reply);
}

/** Reject missing, repeated or malformed headers before comparing the fixed-size token. */
function validCsrf(token: IncomingHttpHeaders[string], expected: string)
{
  if (typeof token !== 'string' || !csrfPattern.test(token))
    return false;
  const suppliedBytes = Buffer.from(token, 'hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  return timingSafeEqual(suppliedBytes, expectedBytes);
}
