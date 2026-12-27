/** @file Let members see shared assistants and let admins create them and check a change. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { memberAuthorisation } from '@opencrane/authz/members';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { z } from 'zod';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { mapComputerRows, type ComputerDbRow } from '@opencrane/projections-computers';
import type { ChatOptions } from '../chat/options.ts';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { readActiveMember, GroupRefused } from '@opencrane/people-access/member-authority';
import { GroupConflict } from '@opencrane/people-groups';
import { change, visibleAssistant } from '@opencrane/agents-shared/reads';
import { createSharedAssistant } from '@opencrane/agents-shared';

/** Check the session, organisation and request origin before reading or creating assistants. */
export function registerAssistantRoutes(
  app: FastifyInstance, config: AuthConfig, options?: ChatOptions,
) {
  app.route({ method: ['GET', 'POST'], url: '/api/assistants', bodyLimit: 8192, handler });
  app.get('/api/assistants/:assistantId', handler);
  app.get('/api/assistants/:assistantId/changes/:commandId', handler);
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) return reply.code(401).send({ status: 'refused' });
    if (!options) return reply.code(503).send({ status: 'unavailable' });
    const origin = new URL(config.redirectUri).origin;
    if (!isOrganisationSession(config, session) ||
        options.silo !== options.binding.silo ||
        (request.method === 'POST' && request.headers.origin !== origin)) {
      return reply.code(403).send({ status: 'refused' });
    }
    try {
      const fresh = request.method === 'POST'
        ? await authorityFence(options.store, performance.now()) : undefined;
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) throw new GroupRefused('Membership required');
      fresh?.include(`member-${memberId}`);
      if (request.method === 'POST') {
        return reply.send(await createSharedAssistant(
          options.store, options.binding, memberId, request.body, fresh));
      }
      const id = recordIdSchema;
      const parameters = z.object({ assistantId: id.optional(), commandId: id.optional() });
      const { assistantId, commandId } = parameters.parse(request.params);
      return await readAssistants(reply, options, memberId, assistantId, commandId);
    } catch (error) {
      return assistantRefusal(reply, error);
    }
  }
}

function assistantRefusal(reply: FastifyReply, error: unknown) {
  let code = 503;
  if (error instanceof z.ZodError) code = 400;
  if (error instanceof GroupRefused) code = 403;
  if (error instanceof GroupConflict) code = 409;
  if (error instanceof AuthorityApplying) code = 503;
  return reply.code(code).send({ status: code === 503 ? 'unavailable' : 'refused' });
}

async function readAssistants(reply: FastifyReply, options: ChatOptions, memberId: string,
  assistantId: string | undefined, commandId: string | undefined) {
  await readActiveMember(options.store, options.binding, memberId);
  const auth = memberAuthorisation(options.binding);
  const admin = (await auth.check(memberId, 'admin')).allowed;
  if (commandId && assistantId) {
    if (!admin) throw new GroupRefused('Admin required');
    const result = await change(options, assistantId, commandId);
    return reply.code(result.status === 'not_found' ? 404 : 200).send(result);
  }
  const result = await options.db.query<ComputerDbRow>(
    `SELECT * FROM computers WHERE silo = $1 AND kind = 'team'
      AND ($2::text IS NULL OR assistant_id = $2) ORDER BY assistant_id`,
    [options.silo, assistantId ?? null]);
  const rows = [];
  for (const computer of mapComputerRows(result.rows)) {
    const row = await visibleAssistant(options, memberId, computer, admin);
    if (row) rows.push(row);
  }
  return reply.send({ rows });
}
