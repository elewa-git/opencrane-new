/** @file Accept private reports from the registered worker for a single hosted tool run. */
import { randomBytes } from 'node:crypto';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { sha256Hex as credentialDigest } from '@opencrane/events-digest';
import { mcpInstanceWorkerRegistration, mcpInstanceObservation }
  from '@opencrane/tools-instances/observation';

import { integrationFailureSchema, invalidBody } from '../integration-failure.ts';
import { IntegrationStatus } from '../integration-status.ts';
import { instanceBodyLimitBytes, instanceId } from './instance-input.ts';
import { instanceError } from './instance-routes.ts';
import type { InstanceLease, InstanceWorker } from './instance.types.ts';

const workerPassBytes = 32;
const workerPassLifetimeMs = 30_000;
const reportPath = '/internal/mcp/instances/:instanceId/observations';

/** Defer validation of the report body to Tools until the worker pass has been checked. */
type ObservationRoute = { Body: Parameters<typeof mcpInstanceObservation>[4] };

const parameters = z.strictObject({ instanceId });

/** Refuse an expired or mismatched pass without disclosing which check failed. */
function refuseWorker(reply: FastifyReply)
{
  const response = { status: IntegrationStatus.Refused };
  reply.code(403);
  return reply.send(response);
}

/** Stop pending reports before dropping the registration. */
function retire(leases: Map<string, InstanceLease>, digest: string, lease: InstanceLease)
{
  clearTimeout(lease.expiryTimer);
  lease.controller.abort();
  leases.delete(digest);
}

/** Schedule expiry without holding the original bearer credential. */
function retain(leases: Map<string, InstanceLease>, digest: string, lease: InstanceLease)
{
  /** Cancel pending work when the worker pass expires. */
  function expire()
  {
    retire(leases, digest, lease);
  }
  const remainingMs = Math.max(0, lease.expiresAt - Date.now());
  lease.expiryTimer = setTimeout(expire, remainingMs);
  lease.expiryTimer.unref();
  leases.set(digest, lease);
}

/** Accept reports only from the current worker with an unexpired pass. */
export function registerMcpInstanceWorkerRoutes(app: FastifyInstance, store: EventStore,
  silo: string)
{
  const leases = new Map<string, InstanceLease>();
  const routeOptions = { bodyLimit: instanceBodyLimitBytes, errorHandler: invalidBody };
  app.post<ObservationRoute>(reportPath, routeOptions, observe);
  app.addHook('onClose', clear);

  /** Retire all registrations when Server shuts down. */
  function clear()
  {
    for (const [digest, lease] of leases)
    {
      retire(leases, digest, lease);
    }
    return Promise.resolve();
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
        retire(leases, digest, lease);
      }
    }
    const pass = randomBytes(workerPassBytes);
    const authorization = `Bearer ${pass.toString('hex')}`;
    const expiresAt = now + workerPassLifetimeMs;
    const controller = new AbortController();
    const lease = { worker, expiresAt, controller };
    const passDigest = credentialDigest(authorization);
    retain(leases, passDigest, lease);
    return { authorization, expiresAt };
  }

  /** Check the pass and run before forwarding the report to Tools. */
  async function observe(request: FastifyRequest<ObservationRoute>, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const authorization = request.headers.authorization;
    if (!authorization)
    {
      return refuseWorker(reply);
    }
    const digest = credentialDigest(authorization);
    const lease = leases.get(digest);
    if (!lease || lease.expiresAt <= Date.now())
    {
      if (lease)
      {
        retire(leases, digest, lease);
      }
      return refuseWorker(reply);
    }
    try
    {
      const requested = parameters.parse(request.params);
      if (requested.instanceId !== lease.worker.instanceId)
      {
        return refuseWorker(reply);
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
