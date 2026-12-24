import { z } from 'zod';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { AuthConfig } from '@opencrane/auth';
import { chatIdSchema } from '@opencrane/events';
import { isAuthorityChanged } from '@opencrane/authz';
import { requireMember, MemberRefusal } from '../members/guard.ts';
import { isChatRefused } from '@opencrane/conversations/access';
import type { ChatOptions } from './options.ts';
import { load, review, publish, PublicationConflict } from '@opencrane/conversations/child-publication';

/** Keep the body limit and safe request logging on both routes. */
export function registerPublicationRoutes(app: FastifyInstance, config: AuthConfig,
  options?: ChatOptions) {
  const base = '/api/conversations/:conversationId';
  /** Omit the conversation identifier and reviewed text from request logs. */
  function requestLog() {
    return { operation: 'child-publication' };
  }
  const logSerializers = { req: requestLog };
  /** Refuse malformed bodies without returning their contents. */
  function invalidBody(_error: unknown, _request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    return reply.code(400).send({ status: 'refused' });
  }
  const routeOptions = { bodyLimit: 160_000, logSerializers, errorHandler: invalidBody };
  app.post(`${base}/publication-review`, routeOptions, handler);
  app.post(`${base}/publications`, routeOptions, handler);
  /** Check the signed-in member before reading either conversation. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    try {
      const { conversationId } = z.object({ conversationId: chatIdSchema }).parse(request.params);
      const context = await requireMember(request, reply, config, options, { write: true });
      const loaded = await load(context.options, context.memberId, conversationId);
      const operation = request.routeOptions.url?.endsWith('/publication-review') ? review : publish;
      const response = await operation(context.options, context.memberId, loaded,
        request.body, config.cookieSecret);
      return reply.send(response);
    } catch (error) {
      if (error instanceof MemberRefusal) {
        return reply.code(error.statusCode).send({ status: error.status });
      }
      if (isChatRefused(error)) return reply.code(403).send({ status: 'refused' });
      if (error instanceof PublicationConflict) {
        return reply.code(409).send({ status: error.message });
      }
      if (isAuthorityChanged(error)) return reply.code(409).send({ status: 'review_stale' });
      if (error instanceof z.ZodError) return reply.code(400).send({ status: 'refused' });
      request.log.warn({ operation: 'child-publication' }, 'Publication unavailable');
      return reply.code(503).send({ status: 'unavailable' });
    }
  }
}
