import { sha256Hex as credentialDigest } from '@opencrane/events/digest';
import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { z } from 'zod';
import { integrationFailureSchema } from './integration-failure.ts';
import { mcpInstanceWorkerRegistration, mcpInstanceObservation }
  from '@opencrane/tools-catalogue/instances/observation';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { instanceError, invalidBody } from './instance-routes.ts';
import type { InstanceLease, InstanceWorker } from './instance.types.ts';

/** Defer validation of the report body to Tools until the worker pass has been checked. */
type ObservationRoute = { Body: Parameters<typeof mcpInstanceObservation>[4] };

const parameters = z.strictObject({ instanceId: idSchema.regex(/^[a-f0-9]{64}$/u) });

/** Accept reports only from the current worker with an unexpired pass. */
export function registerMcpInstanceWorkerRoutes(app: FastifyInstance, store: EventStore,
  silo: string)
{
  const leases = new Map<string, InstanceLease>();
  const routeOptions = { bodyLimit: 4096, errorHandler: invalidBody };
  app.post<ObservationRoute>('/internal/mcp/instances/:instanceId/observations', routeOptions, observe);
  app.addHook('onClose', clear);

  /** Stop pending reports before dropping the registration. */
  function retire(digest: string, lease: InstanceLease)
  {
    clearTimeout(lease.expiryTimer);
    lease.controller.abort();
    leases.delete(digest);
  }

  /** Retire all registrations when Server shuts down. */
  function clear()
  {
    for (const [digest, lease] of leases)
    {
      retire(digest, lease);
    }
    return Promise.resolve();
  }

  /** Schedule expiry without holding the original bearer credential. */
  function retain(digest: string, lease: InstanceLease)
  {
    /** Cancel pending work when the worker pass expires. */
    function expire()
    {
      retire(digest, lease);
    }
    lease.expiryTimer = setTimeout(expire, Math.max(0, lease.expiresAt - Date.now()));
    lease.expiryTimer.unref();
    leases.set(digest, lease);
  }

  /** Issue passes only to trusted server code. No HTTP route can register a worker. */
  async function register(input: InstanceWorker)
  {
    const worker = await mcpInstanceWorkerRegistration(store, silo, input);
    const now = Date.now();
    for (const [digest, lease] of leases)
    {
      if (lease.expiresAt <= now || lease.worker.instanceId === worker.instanceId)
      {
        retire(digest, lease);
      }
    }
    const authorization = `Bearer ${randomBytes(32).toString('hex')}`;
    const expiresAt = now + 30_000;
    const controller = new AbortController();
    const lease = { worker, expiresAt, controller };
    retain(credentialDigest(authorization), lease);
    return { authorization, expiresAt };
  }

  /** Check the pass and run before forwarding the report to Tools. */
  async function observe(request: FastifyRequest<ObservationRoute>, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const digest = credentialDigest(request.headers.authorization ?? '');
    const lease = leases.get(digest);
    if (!lease || lease.expiresAt <= Date.now())
    {
      if (lease)
      {
        retire(digest, lease);
      }
      return reply.code(403).send({ status: 'refused' });
    }
    try
    {
      const { instanceId } = parameters.parse(request.params);
      if (instanceId !== lease.worker.instanceId)
      {
        return reply.code(403).send({ status: 'refused' });
      }
      const permission = { expiresAt: lease.expiresAt, signal: lease.controller.signal };
      return await mcpInstanceObservation(store, silo, lease.worker, permission, request.body);
    }
    catch (error)
    {
      const cause = integrationFailureSchema.parse(error);
      return instanceError(reply, cause);
    }
  }
  return { register };
}
