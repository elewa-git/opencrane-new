/** @file Send public failure states for settings, spending reports and worker requests. */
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

/** Pair each supported HTTP code with the only outcome a caller may see. */
const failureStatuses = {
  400: IntegrationStatus.Refused,
  401: IntegrationStatus.Refused,
  403: IntegrationStatus.Refused,
  404: IntegrationStatus.Unknown,
  409: IntegrationStatus.Restart,
  503: IntegrationStatus.Unavailable,
} as const;

/** Send the public outcome without passing session, parser or credential details to the browser. */
export function sendIntegrationFailure(reply: FastifyReply, code: keyof typeof failureStatuses)
{
  const status = failureStatuses[code];
  const response = { status };
  reply.code(code);
  return reply.send(response);
}
