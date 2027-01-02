/** @file Let a member select or clear the account to use for a tool. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { changeConnectionSelection } from '@opencrane/tools-credentials-choice';
import {
  SelectionInputInvalid, SelectionConflict,
} from '@opencrane/tools-credentials-choice/refusals';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { z } from 'zod';
import {
  connectionSelectionBodySchema as bodySchema,
} from '@opencrane/protocol-tools-personal';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { sameOrigin } from '../../members/guard.ts';
import { invalidBody } from '../integration-failure.ts';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id });
const emptyQuery = z.strictObject({});

/** Accept a request to choose an account revision or clear a previous choice. */
export function registerConnectionSelection(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions) {
  const postOptions = { bodyLimit: 24 * 1024, errorHandler: invalidBody };
  app.post('/api/my/tools/:serverId/selection', postOptions, handler);
  /** Check the session, origin and request before asking Tools to save the selection. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return reply.code(401).send({ status: 'refused' });
    }
    if (!isOrganisationSession(config, session) || !sameOrigin(request, config)) {
      return reply.code(403).send({ status: 'refused' });
    }
    if (!options) {
      return reply.code(503).send({ status: 'unavailable' });
    }
    if (options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused' });
    }
    try {
      const reference = parameters.parse(request.params);
      emptyQuery.parse(request.query);
      const body = bodySchema.parse(request.body);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        throw new MemberAccessRefused('Active membership required');
      }
      const input = { ...body, ...reference };
      const receipt = await changeConnectionSelection(options.store, options.binding, memberId,
        input, { loadConfiguration: options.loadOAuthConfiguration });
      return reply.send(receipt);
    } catch (error) {
      if (error instanceof MemberAccessRefused) {
        return reply.code(403).send({ status: 'refused' });
      }
      if (error instanceof z.ZodError || error instanceof SelectionInputInvalid) {
        return reply.code(400).send({ status: 'refused' });
      }
      if (error instanceof SelectionConflict) {
        return reply.code(409).send({ status: 'refused' });
      }
      return reply.code(503).send({ status: 'unavailable' });
    }
  }
}
