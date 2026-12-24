import { spendingEffectsContinuation as continuation, SpendingEffectsRestart as SpendingRestart }
  from '@opencrane/models';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth';
import type { EventStore } from '@opencrane/event-store';
import { readSpendingEffects } from '@opencrane/models';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people';
import { spendingEffectsQuerySchema, spendingEffectsResponseSchema,
  type SpendingEffectsQuery, type SpendingEffectsResponse } from '@opencrane/protocol';
import type { Query } from '@opencrane/projections';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { IntegrationOptions } from '../integrations/routes.ts';
import { sessionFor } from '../members/routes.ts';

type ReadOptions = IntegrationOptions & { store: EventStore; modelDb: Query };

export function registerSpendingEffects(app: FastifyInstance, config: AuthConfig,
  options?: IntegrationOptions) {
  app.get('/api/org/spending/effects', handle);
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
    const query = spendingEffectsQuerySchema.safeParse(request.query);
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
      return reply.send(spendingEffectsResponseSchema.parse(loaded.value));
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

type SavedEffect = Awaited<ReturnType<typeof readSpendingEffects>>['rows'][number];
function safeRow(record: SavedEffect): SpendingEffectsResponse['rows'][number] {
  const { eventId, permitId, position, time, type, outcome, costCents, settledCents,
    resolvedBy, changeRef } = record;
  return { eventId, permitId, position, time, type, outcome, costCents, settledCents,
    resolvedBy, changeRef };
}
async function loadPage(options: ReadOptions, query: SpendingEffectsQuery, secret: string) {
  const deadline = performance.now() + 2000;
  const cursor = continuation(secret, options.silo, query);
  // Include effect streams and capture once; later activity does not change this read.
  const position = await options.store.head(undefined, deadline);
  const input = { after: cursor.after, limit: query.limit, permitId: query.permitId };
  const page = await readSpendingEffects(options.modelDb, options.silo, input, deadline);
  if (page.sequence < position) throw new Error('Spending unavailable');
  // Detect a replacement between the reader's checkpoint query and its effect rows.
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
