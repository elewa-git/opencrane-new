/** @file Let owners and admins see the organisation's computers and their current state. */
import type { FastifyInstance } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { connectComputers, connectMemberFeed } from '@opencrane/projections-database/postgres';
import type { ComputersResponse } from '@opencrane/protocol-computers-inventory/types';
import { sessionFor } from '@opencrane/auth-sessions/request';

/** Supply the computer list and the services that check who may read it. */
export interface ComputerOptions {
  /** List computers only for this customer installation. */
  silo: string;
  /** Check the reader's current membership against the event log. */
  store: EventStore;
  /** Find the member who belongs to the signed-in identity. */
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
  /** Read the saved list of computers. */
  computers: Pick<ReturnType<typeof connectComputers>, 'rows'>;
  /** Check administrator rights here. Requests are refused if its silo differs. */
  binding: Binding;
  /** Replace the system clock in tests. */
  now?: () => Date;
}

/** Check administrator rights on every request before returning the list. */
export function registerComputerRoutes(app: FastifyInstance, config: AuthConfig, options?: ComputerOptions): void {
  app.get('/api/org/computers', async (request, reply) => {
    const now = options?.now ?? (() => new Date());
    const session = sessionFor(request, config, now());
    if (!session) return reply.code(401).send({ status: 'refused', reason: 'no_session' });
    if (!options) return reply.code(503).send({ status: 'unavailable' });
    if (!config.expectedOrgId) return reply.code(503).send({ status: 'unavailable' });
    if (!isOrganisationSession(config, session)) {
      return reply.code(403).send({ status: 'refused', reason: 'wrong_silo' });
    }
    if (options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused', reason: 'wrong_silo' });
    }
    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) return reply.code(403).send({ status: 'refused', reason: 'admin_required', requiredRole: 'Owner or Admin' });
      await readActiveMember(options.store, options.binding, memberId, 'admin');
      const response: ComputersResponse = {
        rows: await options.computers.rows(options.silo), loadedAt: now().toISOString(),
      };
      return reply.send(response);
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        const refusal = {
          status: 'refused', reason: 'admin_required', requiredRole: 'Owner or Admin',
        };
        return reply.code(403).send(refusal);
      }
      request.log.error({ operation: 'computers.read' }, 'Computers unavailable');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}
