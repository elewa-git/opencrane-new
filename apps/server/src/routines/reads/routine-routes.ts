/** @file Register the public HTTP endpoints for routine metadata and history. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth/request-session';
import { readRoutineMetadata } from './routine-read.ts';
import { readRoutineRuns, routineRunsQuery } from './routine-runs.ts';
import { ListChanged } from '@opencrane/projections-pagination';
import { readRoutineList, routineListQuery } from './routine-list.ts';

const routeFields = z.object({ routineId: recordIdSchema.optional() });
const parameters = routeFields.strict();

/** Expose routine lists, individual records and past runs as read-only routes. */
export function registerRoutineReads(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  app.get('/api/routines', handler);
  app.get('/api/routines/:routineId', handler);
  app.get('/api/routines/:routineId/runs', handler);
  /** Require an organisation session and an active member before serving any routine data. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      const response = reply.code(401);
      return response.send({ status: 'refused' });
    }
    if (!isOrganisationSession(config, session)) {
      const response = reply.code(403);
      return response.send({ status: 'refused' });
    }
    if (!options) {
      const response = reply.code(503);
      return response.send({ status: 'unavailable' });
    }
    if (options.silo !== options.binding.silo) {
      const response = reply.code(403);
      return response.send({ status: 'refused' });
    }
    const parsed = parameters.safeParse(request.params);
    if (!parsed.success) {
      const response = reply.code(400);
      return response.send({ status: 'refused' });
    }
    const runs = request.routeOptions.url === '/api/routines/:routineId/runs';
    const query = routineRunsQuery.safeParse(request.query);
    if (runs && !query.success)
    {
      const response = reply.code(400);
      return response.send({ status: 'refused' });
    }
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        throw new MemberAccessRefused('Active membership required');
      }
      if (parsed.data.routineId === undefined) {
        return await sendRoutineList(request, reply, options, memberId, config.cookieSecret);
      }
      if (runs && query.success) {
        const page = await readRoutineRuns(options, memberId, parsed.data.routineId,
          query.data, config.cookieSecret);
        return reply.send(page);
      }
      const metadata = await readRoutineMetadata(options.store, options.binding,
        memberId, parsed.data.routineId);
      return reply.send(metadata);
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        const response = reply.code(403);
        return response.send({ status: 'refused' });
      }
      if (error instanceof ListChanged) {
        const response = reply.code(409);
        return response.send({ status: 'restart' });
      }
      const response = reply.code(503);
      return response.send({ status: 'unavailable' });
    }
  }
}

/** Validate the requested list view and send a page scoped to the signed-in member. */
async function sendRoutineList(request: FastifyRequest, reply: FastifyReply,
  options: GroupOptions, memberId: string, secret: string)
{
  const query = routineListQuery.safeParse(request.query);
  if (!query.success)
  {
    const response = reply.code(400);
    return response.send({ status: 'refused' });
  }
  const page = await readRoutineList(options, memberId, query.data, secret);
  return reply.send(page);
}
