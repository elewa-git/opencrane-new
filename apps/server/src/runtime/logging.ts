/** @file Remove private request details before writing Server logs. */
// Builds the server's logger: @opencrane/observability's pino factory (JSON to
// stdout, secrets redacted and URL queries removed on every line) plus a request
// serializer that keeps a request line to the method, the path, the host
// and the port. server.test.ts and main.test.ts check the server's own lines.
import { createLogger } from '@opencrane/observability';
import type { Logger } from '@opencrane/observability/service-logger.types';
import { redactUrl } from '@opencrane/observability/redact';
import type { LogDestination } from '@opencrane/observability/logger.types';
import type { FastifyRequest } from 'fastify';

/** Fastify's own default `req` serializer shape, but with the URL query removed. `socket` can be missing (a request made without a real connection), and a serializer that throws would take the process down, so it is read defensively. */
export function redactedRequestSerializer(req: Pick<FastifyRequest, 'method' | 'url' | 'host'> & { socket?: { remotePort?: number } }): Record<string, unknown> {
  return {
    method: req.method,
    url: redactUrl(req.url),
    host: req.host,
    remotePort: req.socket?.remotePort,
  };
}

/** Build the logger apps/server passes to Fastify as `loggerInstance`. The level comes from `LOG_LEVEL` (default `info`); a test passes `destination` to capture the lines. */
export function createServerLogger(destination?: LogDestination): Logger {
  return createLogger('opencrane-server', {
    serializers: { req: redactedRequestSerializer },
    ...(destination !== undefined ? { destination } : {}),
  });
}
