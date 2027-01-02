/** @file Explain a tool permission without revealing tools the caller cannot see. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import { wrongSilo } from '@opencrane/event-store/event-history';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { toolAccessExplanationSchema } from '@opencrane/protocol-people-inventory';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { explanationViewerIsAdmin, loadExplanation } from '@opencrane/tools-catalogue-explanation/explanation';

import { requireMember, sameOrigin } from '../../members/guard.ts';
import { integrationFailureSchema } from '../integration-failure.ts';
import { IntegrationStatus } from '../integration-status.ts';

const explanationTimeoutMs = 10_000;
const text = z.string();
const toolName = text.regex(/^[A-Za-z0-9_.-]{1,100}$/u);
const parameters = z.strictObject({ serverId: idSchema });
const query = z.strictObject({ requesterId: idSchema, assistantId: idSchema, toolName });
const refused = { status: IntegrationStatus.Refused };
const unavailable = { status: IntegrationStatus.Unavailable };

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
        reply.code(503);
        void reply.send(unavailable);
      }
    }
    reply.header('cache-control', 'no-store');
    const watchdog = setTimeout(expire, explanationTimeoutMs);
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
    reply.code(error.statusCode);
    const refusal = { status: error.status };
    return reply.send(refusal);
  }
  if (error instanceof z.ZodError)
  {
    reply.code(400);
    return reply.send(refused);
  }
  if (error instanceof MemberAccessRefused ||
      error instanceof Error && error.message === wrongSilo)
  {
    reply.code(403);
    return reply.send(refused);
  }
  reply.code(503);
  return reply.send(unavailable);
}
