/** @file Finish active requests and close Server's resources before the shutdown deadline. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { FastifyInstance } from 'fastify';
import type { WebSocketServer } from 'ws';

import { shutdownTelemetry } from '../telemetry/telemetry.ts';
import type { ReportFlushFailure } from '../telemetry/telemetry.types.ts';

const goingAway = 1001;
const closingMessage = 'server shutting down';
const failedExit = 1;
const cleanExit = 0;
const rejected = 'rejected';

/** Let the process report a failed flush while the other resources finish closing. */
function flushFailed(cause: Parameters<ReportFlushFailure>[0]): never
{
  throw new Error('Telemetry shutdown failed', { cause });
}

/** Wait for all WebSockets to close or for the grace period to expire. */
async function closeSockets(sockets: WebSocketServer): Promise<void>
{
  for (const socket of sockets.clients)
    socket.close(goingAway, closingMessage);

  const closed = Promise.withResolvers<void>();
  /** Propagate a failed WebSocket close to the final process result. */
  function finished(error?: Error)
  {
    if (error)
      closed.reject(error);
    else
      closed.resolve();
  }
  sockets.close(finished);
  return closed.promise;
}

/** Check every cleanup result without including private exception details in the exit log. */
export function closeFailed(result: PromiseSettledResult<void>)
{
  return result.status === rejected;
}

/** Allow pending close callbacks one last turn before forcing a failed exit. */
function forceExit(): never
{
  process.exit(failedExit);
}

/** Close active connections and run cleanup once within the configured grace period. */
export function installShutdown(app: FastifyInstance, sockets: WebSocketServer,
  graceMs: number, closeResources: () => Promise<void>)
{
  let closing = false;
  let timedOut = false;
  let cleanup: Promise<PromiseSettledResult<void>[]> | undefined;

  /** Release connections that became idle after the first shutdown sweep. */
  function closeIdle()
  {
    app.server.closeIdleConnections();
  }

  /** Wait for the response to finish before closing its keep-alive connection. */
  function responseFinished()
  {
    if (closing)
      setImmediate(closeIdle);
  }

  /** Watch responses that may still be active when the process receives a signal. */
  function watchRequest(_request: IncomingMessage, response: ServerResponse)
  {
    response.once('finish', responseFinished);
  }

  /** Share one cleanup attempt between the normal drain and the deadline handler. */
  function clean()
  {
    if (!cleanup)
    {
      const resources = closeResources();
      const telemetry = shutdownTelemetry(flushFailed);
      cleanup = Promise.allSettled([resources, telemetry]);
    }
    return cleanup;
  }

  /** Stop stalled connections and start any outstanding cleanup before forced exit. */
  function expire()
  {
    timedOut = true;
    app.log.error('server shutdown timed out');
    app.server.closeAllConnections();
    for (const socket of sockets.clients)
      socket.terminate();
    void clean();
    setImmediate(forceExit);
  }

  /** Give requests the full grace period and exit immediately on a second signal. */
  function stop()
  {
    const startedAt = performance.now();
    const signalReceivedAtMs = Date.now();
    const signal = { signalReceivedAtMs };
    if (closing)
    {
      app.log.error(signal, 'server shutdown forced');
      forceExit();
    }
    closing = true;
    app.log.info(signal, 'server shutdown started');
    void drain(startedAt);
  }

  /** Keep cleanup running even if a connection fails to close. Report the combined outcome. */
  async function drain(startedAt: number)
  {
    const deadline = setTimeout(expire, graceMs);
    const websocketClosed = closeSockets(sockets);
    const httpClosed = app.close();
    closeIdle();

    const connections = await Promise.allSettled([httpClosed, websocketClosed]);
    const resources = await clean();
    clearTimeout(deadline);
    const elapsedMs = performance.now() - startedAt;
    const duration = { elapsedMs };
    if (timedOut || connections.some(closeFailed) || resources.some(closeFailed))
    {
      app.log.error(duration, 'server shutdown failed');
      forceExit();
    }
    app.log.info(duration, 'server shutdown completed');
    process.exit(cleanExit);
  }

  app.server.on('request', watchRequest);
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
