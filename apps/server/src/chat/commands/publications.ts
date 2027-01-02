/** @file Review and publish a reply from a side conversation to its parent. */
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest, FastifyReply, FastifyError } from 'fastify';
import type { AuthConfig } from '@opencrane/auth/config';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import { staleChildReview } from '@opencrane/protocol-conversations-children';
import { requireMember } from '../../members/guard.ts';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ChatOptions } from '../options.ts';
import { load, review, publish } from '@opencrane/conversations-children-publication';
import { PublicationConflict } from '@opencrane/conversations-children-publication/refusal';
import { reviewInput, publishInput } from '@opencrane/conversations-children-publication/checks';

/** Limit the request before reading either conversation or its members. */
const bodyLimit = 160_000;
const conversationPath = z.object({ conversationId: chatIdSchema });
/** Identify both publication endpoints in logs without disclosing the conversation or draft. */
const publicationLogName = 'child-publication';
const reviewPath = '/publication-review';

/** Omit the conversation identifier and reviewed text from request logs. */
function requestLog()
{
  return { operation: publicationLogName };
}

/** Keep errors and the private draft out of the response. */
function sendStatus(reply: FastifyReply, code: number, status: string)
{
  const response = reply.code(code);
  const body = { status };
  return response.send(body);
}

/** Refuse malformed bodies without returning their contents. */
function invalidBody(_error: FastifyError, _request: FastifyRequest, reply: FastifyReply)
{
  reply.header('cache-control', 'no-store');
  return sendStatus(reply, 400, MemberAccessStatus.Refused);
}

/** Keep the body limit and safe request logging on both routes. */
export function registerPublicationRoutes(app: FastifyInstance, config: AuthConfig,
  options?: ChatOptions)
{
  const base = '/api/conversations/:conversationId';
  const logSerializers = { req: requestLog };
  const routeOptions = { bodyLimit, logSerializers, errorHandler: invalidBody };
  app.post(base + reviewPath, routeOptions, handler);
  app.post(`${base}/publications`, routeOptions, handler);

  /** Check the signed-in member before reading either conversation. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    try
    {
      const { conversationId } = conversationPath.parse(request.params);
      const access = { write: true } as const;
      const context = await requireMember(request, reply, config, options, access);
      const loaded = await load(context.options, context.memberId, conversationId);

      // Do not reveal command errors before checking access to both conversations.
      if (request.routeOptions.url?.endsWith(reviewPath))
      {
        const input = reviewInput.parse(request.body);
        const response = await review(context.options, context.memberId, loaded,
          input, config.cookieSecret);
        return reply.send(response);
      }
      const input = publishInput.parse(request.body);
      const response = await publish(context.options, context.memberId, loaded,
        input, config.cookieSecret);
      return reply.send(response);
    }
    catch (error)
    {
      if (error instanceof MemberRefusal)
        return sendStatus(reply, error.statusCode, error.status);
      if (error instanceof Error && isChatRefused(error))
        return sendStatus(reply, 403, MemberAccessStatus.Refused);
      if (error instanceof PublicationConflict)
        return sendStatus(reply, 409, error.message);
      if (error instanceof Error && isAuthorityChanged(error))
        return sendStatus(reply, 409, staleChildReview);
      if (error instanceof z.ZodError)
        return sendStatus(reply, 400, MemberAccessStatus.Refused);
      const failure = { operation: publicationLogName };
      request.log.warn(failure, 'Publication unavailable');
      return sendStatus(reply, 503, MemberAccessStatus.Unavailable);
    }
  }
}
