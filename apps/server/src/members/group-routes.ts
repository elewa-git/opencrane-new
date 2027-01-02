/** @file Connect group reads and changes to the current organisation session. */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { memberAuthorisation } from '@opencrane/authz/members';
import { history } from '@opencrane/event-store/event-history';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { groupCommand, GroupConflict } from '@opencrane/people-groups';
import {
  readActiveMember, MemberAccessRefused as GroupRefused,
} from '@opencrane/people-access/member-authority';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import { readGroups } from '@opencrane/projections-people-groups';
import { groupChangeSchema } from '@opencrane/protocol-people-groups';
import { groupRequestSchema } from '@opencrane/protocol-people-groups/commands';

/** Bound group requests before reading the body. */
const groupBodyLimitBytes = 4096;
/** Allow a separate history deadline before checking the viewer's current access. */
const historyTimeoutMs = 10_000;
/** Keep temporary failures separate from refusals and changes that have yet to appear. */
const groupReply = {
  /** The viewer or request cannot make the requested change. */
  Refused: 'refused',
  /** The service could not check or save a change. */
  Unavailable: 'unavailable',
  /** The command identifier did not appear in the saved history. */
  NotFound: 'not_found',
} as const;
const parameters = z.object({
  groupId: recordIdSchema.optional(),
  commandId: recordIdSchema.optional(),
});
const progress = groupChangeSchema.shape.projection.shape.content.enum;

/** Keep a failed group request free of private membership and policy details. */
function failure(reply: FastifyReply, code: 400 | 401 | 403 | 409 | 503)
{
  const status = code === 503 ? groupReply.Unavailable : groupReply.Refused;
  reply.code(code);
  return reply.send({ status });
}

/** Require a session for every route and the configured application origin for each change. */
export function registerGroupRoutes(
  app: FastifyInstance, config: AuthConfig, options?: GroupOptions,
)
{
  const bodyLimit = groupBodyLimitBytes;
  app.route({ method: ['GET', 'POST'], url: '/api/groups', bodyLimit, handler });
  app.route({ method: ['GET', 'POST'], url: '/api/groups/:groupId', bodyLimit, handler });
  app.get('/api/groups/:groupId/changes/:commandId', handler);

  /** Resolve the actor before loading private information or asking People to save a change. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
      return failure(reply, 401);
    if (!options)
      return failure(reply, 503);
    if (!trustedRequest(request, config, options, session))
      return failure(reply, 403);

    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
        throw new GroupRefused('Active membership required');
      const { groupId, commandId } = parameters.parse(request.params);
      if (request.method === 'GET')
        return await read(reply, options, memberId, groupId, commandId);
      const check = groupRequestSchema(groupId);
      const body = check.parse(request.body);
      const result = await groupCommand(options.store, options.binding, memberId, body);
      return reply.send(result);
    } catch (error) {
      if (error instanceof z.ZodError)
        return failure(reply, 400);
      if (error instanceof GroupRefused)
        return failure(reply, 403);
      if (error instanceof GroupConflict)
        return failure(reply, 409);
      const cause = error instanceof Error ? error.constructor.name : typeof error;
      const diagnostic = { operation: request.routeOptions.url, cause };
      request.log.error(diagnostic, 'Group request unavailable');
      return failure(reply, 503);
    }
  }
}

/** Return a receipt only if the command appears in the requested group's history. */
async function readChange(
  options: GroupOptions, groupId: string, commandId: string, deadline: number,
)
{
  const rows = await history(options.store, `team-${groupId}`, options.silo, deadline);

  /** Match a retry to the original change. */
  function matchesCommand(row: StoredEvent)
  {
    return row.event.commandId === commandId;
  }
  const row = rows.find(matchesCommand);
  if (!row)
    return { status: groupReply.NotFound };
  const checkpoint = await options.db.query<{ sequence: string }>(
    'SELECT sequence FROM projection_checkpoints WHERE name = $1', ['groups']);
  const contentSequence = Number(checkpoint.rows[0]?.sequence ?? 0);
  const content = contentSequence >= row.sequence ? progress.current : progress.applying;
  const applied = await memberAuthorisation(options.binding).applied(row.event.id);
  const iam = applied ? progress.current : progress.applying;
  return {
    status: groupChangeSchema.shape.status.value, groupId, sequence: row.sequence,
    changeId: row.event.id, projection: { content, iam },
  };
}

/** Reject requests for a different organisation, permission binding or write origin. */
function trustedRequest(
  request: FastifyRequest, config: AuthConfig, options: GroupOptions,
  session: { sub: string; orgId: string },
)
{
  if (!isOrganisationSession(config, session))
    return false;
  if (options.silo !== options.binding.silo)
    return false;
  if (request.method !== 'POST')
    return true;
  const origin = new URL(config.redirectUri).origin;
  return request.headers.origin === origin;
}

/** Check access after loading so a removal during the read cannot expose the result. */
async function read(
  reply: FastifyReply, options: GroupOptions, memberId: string, groupId?: string, commandId?: string,
)
{
  const deadline = performance.now() + historyTimeoutMs;
  const result = groupId && commandId
    ? await readChange(options, groupId, commandId, deadline)
    : { rows: await readGroups(options.db, options.silo, groupId) };
  await readActiveMember(options.store, options.binding, memberId, RequiredMemberPermission.Admin);
  const missing = 'status' in result && result.status === groupReply.NotFound;
  reply.code(missing ? 404 : 200);
  return reply.send(result);
}
