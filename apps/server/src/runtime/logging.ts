/** @file Remove private request details before writing Server logs. */
import type { FastifyRequest } from 'fastify';

import { createLogger } from '@opencrane/observability';
import type { Logger } from '@opencrane/observability/service-logger.types';
import { redactUrl } from '@opencrane/observability-redaction';
import type { LogDestination } from '@opencrane/observability/logger.types';

/** Allow injected Fastify requests that have no underlying network socket. */
type LogRequest = Pick<FastifyRequest, 'method' | 'url' | 'host'> & {
  /** Include the remote port only when the socket supplies it. */
  socket?: { remotePort?: number };
};

/** Keep only the request line and connection details, with the query string removed. */
export function redactedRequestSerializer(req: LogRequest)
{
  return {
    method: req.method,
    url: redactUrl(req.url),
    host: req.host,
    remotePort: req.socket?.remotePort,
  };
}

/** Apply the request filter to Fastify logs, including lines captured by an injected writer. */
export function createServerLogger(destination?: LogDestination): Logger
{
  return createLogger('opencrane-server', {
    serializers: { req: redactedRequestSerializer },
    ...(destination !== undefined ? { destination } : {}),
  });
}
