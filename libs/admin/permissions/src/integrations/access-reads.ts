/** @file Show an administrator the saved tool grants and possible recipients. */

import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { readModelAccessCandidates } from '@opencrane/projections-models-access';
import { modelAccessCandidatesQuerySchema, modelAccessCandidatesResponseSchema }
  from '@opencrane/protocol-models-access';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { parameters, registered, progress, loadToolAccess }
  from '@opencrane/tools-catalogue-access/access-reads';

const emptyQuery = z.strictObject({});

/** Require current admin access before listing potential tool grant recipients. */
export async function readToolCandidates(request: FastifyRequest, reply: FastifyReply,
  options: GroupOptions, memberId: string) {
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const { serverId } = parameters.parse(request.params);
  const query = modelAccessCandidatesQuerySchema.parse(request.query);
  const deadline = performance.now() + 10_000;
  if (!await registered(options, serverId, deadline)) {
    return reply.code(404).send({ status: 'not_found' });
  }
  const projection = await progress(options, deadline);
  const candidates = await readModelAccessCandidates(options.db, options.silo,
    query.kind, query.after, query.limit);
  const hasMore = candidates.length > query.limit;
  const rows = candidates.slice(0, query.limit);
  const next = hasMore ? rows.at(-1)!.id : null;
  const response = { rows, next, loadedAt: new Date().toISOString(), projection };
  return reply.send(modelAccessCandidatesResponseSchema.parse(response));
}

/** Check the administrator and tool registration before showing the saved grants. */
export async function readToolAccess(request: FastifyRequest, reply: FastifyReply,
  options: GroupOptions, memberId: string) {
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const { serverId } = parameters.parse(request.params);
  emptyQuery.parse(request.query);
  const deadline = performance.now() + 10_000;
  if (!await registered(options, serverId, deadline)) {
    return reply.code(404).send({ status: 'not_found' });
  }
  return reply.send(await loadToolAccess(options, serverId, deadline));
}
