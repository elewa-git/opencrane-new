/** @file Help an administrator choose the group or assistant a spending limit applies to. */
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { loadPage } from '@opencrane/budgets-choices';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people-access/member-authority';
import {
  budgetChoicesQuerySchema, budgetChoicesResponseSchema,
} from '@opencrane/protocol-models-budgets';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { IntegrationOptions } from '../integrations/routes.ts';
import { sessionFor } from '@opencrane/auth-sessions/request';

/** Serve the groups and assistants an administrator may choose for a spending limit. */
export function registerBudgetChoices(app: FastifyInstance, config: AuthConfig,
  options?: IntegrationOptions) {
  app.get('/api/org/models/scope-choices', handle);
  /** Check current access even if the list failed to load. */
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
    const query = budgetChoicesQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ status: 'refused' });
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) throw new MemberAccessRefused();
      const ready = { ...options, store: options.store, modelDb: options.modelDb };
      const [loaded] = await Promise.allSettled([loadPage(ready, query.data)]);
      // Check current access after loading, including when a dependency failed.
      await readActiveMember(options.store, options.binding, memberId, 'admin');
      if (loaded?.status !== 'fulfilled') {
        return reply.code(503).send({ status: 'unavailable' });
      }
      return reply.send(budgetChoicesResponseSchema.parse(loaded.value));
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        return reply.code(403).send({ status: 'refused' });
      }
      return reply.code(503).send({ status: 'unavailable' });
    }
  }
}
