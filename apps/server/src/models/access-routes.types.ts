import type { GroupOptions as ModelAccessOptions } from '@opencrane/people';
import type { FastifyReply, FastifyRequest } from 'fastify';

/** Send the reply from the handler after Server identifies the member. */
export type ModelAccessReader = (request: FastifyRequest, reply: FastifyReply,
  options: ModelAccessOptions, memberId: string) => Promise<void>;
