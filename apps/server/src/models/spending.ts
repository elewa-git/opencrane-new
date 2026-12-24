import { spendingCallsContinuation as continuation, SpendingCallsRestart as SpendingRestart }
  from '@opencrane/models';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth';
import type { EventStore } from '@opencrane/event-store';
import { readSpendingCalls,
  type SpendingCall } from '@opencrane/models';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people';
import { spendingCallsQuerySchema, spendingCallsResponseSchema,
  type SpendingCallsQuery, type SpendingCallsResponse } from '@opencrane/protocol';
import type { Query } from '@opencrane/projections';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { IntegrationOptions } from '../integrations/routes.ts';
import { sessionFor } from '../members/routes.ts';

type ReadOptions = IntegrationOptions & { store: EventStore; modelDb: Query };

export function registerSpending(app: FastifyInstance, config: AuthConfig,
  options?: IntegrationOptions) {
  app.get('/api/org/spending', handle);
  async function handle(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) return reply.code(401).send({ status: 'refused' });
    if (!options?.store || !options.modelDb || !config.expectedOrgId) {
      return reply.code(503).send({ status: 'unavailable' });
    }
    if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused' });
    }
    const query = spendingCallsQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ status: 'refused' });
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) throw new MemberAccessRefused();
      const ready = { ...options, store: options.store, modelDb: options.modelDb };
      const loading = loadPage(ready, query.data, config.cookieSecret);
      const [loaded] = await Promise.allSettled([loading]);
      // Check current access after loading, including failed reads and invalid continuations.
      await readActiveMember(options.store, options.binding, memberId, 'admin');
      if (loaded.status === 'rejected') throw loaded.reason;
      return reply.send(spendingCallsResponseSchema.parse(loaded.value));
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        return reply.code(403).send({ status: 'refused' });
      }
      if (error instanceof SpendingRestart) {
        return reply.code(409).send({ status: 'restart' });
      }
      return reply.code(503).send({ status: 'unavailable' });
    }
  }
}

function safeRow(call: SpendingCall): SpendingCallsResponse['rows'][number] {
  const { reservationId, permitId, position, payingGroupId, assistantId, reservedAt,
    day, month, heldCents, settledCents, evidence } = call;
  return { reservationId, permitId, position, payingGroupId, assistantId, reservedAt,
    day, month, heldCents, settledCents, evidence };
}
async function loadPage(options: ReadOptions, query: SpendingCallsQuery, secret: string) {
  const deadline = performance.now() + 2000;
  const cursor = continuation(secret, options.silo, query);
  const position = await options.store.head(`budget-${options.silo}`, deadline);
  const input = { after: cursor.after, limit: query.limit, payingGroupId: query.payingGroupId,
    assistantId: query.assistantId, month: query.month };
  const page = await readSpendingCalls(options.modelDb, options.silo, input, deadline);
  if (page.sequence < position) throw new Error('Spending unavailable');
  // Detect a replacement between the reader's checkpoint query and its call rows.
  const progress = await options.modelDb.query<{ generation: string }>(
    'SELECT generation FROM projection_generations WHERE name = $1',
    ['model-budgets'], { deadline });
  const current = progress.rows[0];
  if (!current) throw new Error('Spending unavailable');
  if (Number(current.generation) !== page.generation ||
    cursor.generation !== undefined && cursor.generation !== page.generation) {
    throw new SpendingRestart();
  }
  const rows = page.rows.map(safeRow);
  let next: string | null = null;
  if (page.next !== null) next = cursor.next(page.generation, page.next);
  return { rows, next, sequence: page.sequence, generation: page.generation };
}
