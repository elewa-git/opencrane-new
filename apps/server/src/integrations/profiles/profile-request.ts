/** @file Check that a profile read carries no request body. */
import type { FastifyRequest } from 'fastify';

/** Reject payloads on profile reads even when Fastify leaves the body unparsed. */
export function hasGetBody(request: FastifyRequest) {
  const length = request.headers['content-length'];
  return request.body !== undefined || request.headers['transfer-encoding'] !== undefined ||
    (length !== undefined && length !== '0');
}
