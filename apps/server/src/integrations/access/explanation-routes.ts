/** @file Explain a tool permission without revealing tools the caller cannot see. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from '@opencrane/auth/config';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { toolAccessExplanationSchema } from '@opencrane/protocol-people-inventory';
import { z } from 'zod';
import { integrationFailureSchema } from '../integration-failure.ts';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember, sameOrigin } from '../../members/guard.ts';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { explanationViewerIsAdmin, loadExplanation } from '@opencrane/tools-catalogue/explanation';

const parameters = z.object({ serverId: idSchema }).strict();
const query = z.object({ requesterId: idSchema, assistantId: idSchema,
  toolName: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/u) }).strict();

/** Let a member or admin check why an assistant can use a tool. */
export function registerToolExplanation(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  app.get('/api/org/integrations/:serverId/access/explanation', handler);
  /** Send only one response if checking access takes longer than the request allows. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    /** Send a safe failure if the access check has not returned in time. */
    function expire()
    {
      if (!reply.sent)
      {
        void reply.code(503).send({ status: 'unavailable' });
      }
    }
    reply.header('cache-control', 'no-store');
    const watchdog = setTimeout(expire, 10_000);
    try
    {
      const checks = { write: false };
      const caller = await requireMember(request, reply, config, options, checks);
      if (request.headers.origin && !sameOrigin(request, config))
      {
        throw new MemberAccessRefused('Wrong origin');
      }
      const { serverId } = parameters.parse(request.params);
      const target = query.parse(request.query);
      const admin = await explanationViewerIsAdmin(caller.options, caller.memberId, target.requesterId);
      const body = await loadExplanation(caller.options, serverId, target, admin);
      if (reply.sent)
      {
        return reply;
      }
      return reply.send(toolAccessExplanationSchema.parse(body));
    }
    catch (error)
    {
      if (reply.sent)
      {
        return reply;
      }
      const cause = integrationFailureSchema.parse(error);
      return sendFailure(reply, cause);
    }
    finally
    {
      clearTimeout(watchdog);
    }
  }
}

/** Keep inaccessible tools private and hide unexpected errors from the caller. */
function sendFailure(reply: FastifyReply,
  error: z.output<typeof integrationFailureSchema>)
{
  if (error instanceof MemberRefusal)
  {
    return reply.code(error.statusCode).send({ status: error.status });
  }
  if (error instanceof z.ZodError)
  {
    return reply.code(400).send({ status: 'refused' });
  }
  if (error instanceof MemberAccessRefused ||
      error instanceof Error && error.message === 'Wrong silo')
  {
    return reply.code(403).send({ status: 'refused' });
  }
  return reply.code(503).send({ status: 'unavailable' });
}
