/** @file Show administrators each saved report, including earlier reports for one permit. */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { loadPage } from '@opencrane/models-spending-pages/effects';
import { SpendingRestart } from '@opencrane/models-spending-cursors/effects';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people/member-authority';
import { spendingEffectsQuerySchema } from '@opencrane/protocol-models-spending/queries';
import { spendingEffectsResponseSchema } from '@opencrane/protocol-models-spending/responses';
import type { IntegrationOptions } from '../../integrations/routes.ts';
import { sessionFor } from '@opencrane/auth/request-session';

/** Register the organisation route for the history of saved effects. */
export function registerSpendingEffects(app: FastifyInstance, config: AuthConfig,
  options?: IntegrationOptions) {
  app.get('/api/org/spending/effects', handle);
  /** Check current access before disclosing a page, an error or a reason to restart. */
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
