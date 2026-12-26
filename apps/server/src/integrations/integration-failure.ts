/** @file Keep parser diagnostics private across the tool settings and worker routes. */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { IntegrationStatus } from './integration-status.ts';
import type { PersonalConnectionReason } from './personal/personal-connection.types.ts';

// A constructed ZodError may not inherit from Error. Both forms identify invalid input.
const failure = z.union([z.instanceof(Error), z.instanceof(z.ZodError), z.undefined()]);

/** Keep recognised errors intact and treat other rejected values as unavailable. */
export const integrationFailureSchema = failure.catch(undefined);

/** Keep parser diagnostics and oversized request data out of the response. */
export function invalidBody(error: Error & { statusCode?: number }, _request: FastifyRequest,
  reply: FastifyReply, reason?: PersonalConnectionReason)
{
  reply.header('cache-control', 'no-store');
  const statusCode = error.statusCode === 413 ? 413 : 400;
  const status = IntegrationStatus.Refused;
  const response = reason ? { status, reason } : { status };
  reply.code(statusCode);
  return reply.send(response);
}
