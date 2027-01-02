/** @file Check each registered tool server and record the result for administrator review. */
import { randomBytes } from 'node:crypto';
import type { FastifyBodyParser, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { envelope } from '@opencrane/event-store/model-event';
import { history, wrongSilo } from '@opencrane/event-store/event-history';
import { isEventStoreUnavailable } from '@opencrane/event-store-nats-connection';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { losslessJson } from '@opencrane/events-json';
import { ToolDiscoveryEventType } from '@opencrane/events-tools-catalogue';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { CatalogueOperation } from '@opencrane/tools-catalogue-approval/reference';
import type { CatalogueJob } from '@opencrane/tools-catalogue-approval/reference.types';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { reviewHostedRegistration } from '@opencrane/tools-credentials-startup/review';
import { discoverInventory } from '@opencrane/agents-catalogue/discover';
import { maximumRequestBytes, remoteRequest } from '@opencrane/tools-discovery/remote';
import type { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { InventoryFailure } from '@opencrane/tools-discovery/types';
import { discoveryRequestSchema } from '@opencrane/tools-discovery/validation';

import { requireCataloguePage } from './approval.ts';
import type { CatalogueAccess } from './approval.types.ts';

const reasons = new Set([
  'unsafe_address', 'invalid_endpoint', 'discovery_sign_in', 'discovery_denied',
  'redirect_refused', 'response_limit', 'network_refused',
  ...Object.values(InventoryFailure),
]);

const text = z.string();
const registrationData = z.object({ serverId: text, kind: text });
const registrationSource = z.object({ kind: text });
const remoteAddress = z.object({ kind: z.literal(ToolServerSource.Remote), locator: text });
const serverParams = z.object({ serverId: text });
const installationRequired = 'install_identity_required';
const jsonMime = 'application/json';
const installationKeyBytes = 32;
const defaultDeadlineMs = 30_000;
const discoveryTimeout = 'discovery_timeout';
const appendUnavailable = 'Discovery append unavailable';
const refusalBody = z.object({ reason: text });
const resultBody = z.object({ resultJson: text });

/** A concurrent installer can already have saved the outcome for this registration. */
const completedWrites = new Set<AppendResult['status']>(['appended', 'conflict']);

/** Reject duplicate keys before the request reaches the installation identity check. */
const parseRequest: FastifyBodyParser<string> = function parseRequest(_request, body, done)
{
  try
  {
    losslessJson(body);
    const fields = messageJsonSchema.parse(JSON.parse(body));
    done(null, fields);
  }
  catch (cause)
  {
    done(new Error('Invalid quarantine request', { cause }));
  }
};

type InstallationLease = {
  job: CatalogueJob;
  signal: AbortSignal;
};

/** Serve the private discovery route only for active installation requests. */
function registerInstallationRoute(
  app: FastifyInstance,
  store: EventStore,
  silo: string,
  access: CatalogueAccess,
  leases: ReadonlyMap<string, InstallationLease>,
)
{
  /** Send only a permitted read to the address saved during registration. */
  async function requestTools(req: FastifyRequest, reply: FastifyReply)
  {
    const authorization = req.headers.authorization;
    const lease = authorization ? leases.get(authorization) : undefined;
    const { serverId } = serverParams.parse(req.params);
    if (!lease || lease.job.serverId !== serverId || lease.signal.aborted)
    {
      reply.code(403);
      return { reason: installationRequired };
    }

    try
    {
      const command = discoveryRequestSchema.parse(req.body);
      const rows = await history(store, `mcp-${serverId}`, silo);
      if (rows.length !== 1 || rows[0]?.event.type !== ToolRegistrationEventType.Registered)
        throw new Error(InventoryFailure.Protocol);

      const { job, signal } = lease;
      if (rows[0].event.id !== job.registrationId || rows[0].sequence !== job.registrationSequence)
        throw new Error(InventoryFailure.Protocol);

      const data = remoteAddress.parse(rows[0].event.data);
      await requireCataloguePage(access.approve, job, command.method, signal);
      signal.throwIfAborted();
      return await remoteRequest(data.locator, command.method, command.cursor, access.network, signal);
    }
    catch (error)
    {
      const reason = error instanceof Error && reasons.has(error.message)
        ? error.message : InventoryFailure.Protocol;
      reply.code(422);
      return { reason };
    }
  }

  /** Apply the stricter JSON parser only to the internal installation route. */
  function registerRoute(route: FastifyInstance, _options: object, done: () => void)
  {
    const parser = { parseAs: 'string' } as const;
    const options = { bodyLimit: maximumRequestBytes };
    route.removeContentTypeParser(jsonMime);
    route.addContentTypeParser(jsonMime, parser, parseRequest);
    route.post('/internal/mcp/:serverId', options, requestTools);
    done();
  }
  void app.register(registerRoute);
}

/** Return only a checked discovery result from the private route. */
async function readCataloguePage(
  app: FastifyInstance,
  serverId: string,
  authorization: string,
  method: InventoryMethod,
  cursor?: string,
): Promise<string>
{
  const payload = { method, ...(cursor ? { cursor } : {}) };
  const request = {
    method: 'POST' as const,
    url: `/internal/mcp/${serverId}`,
    headers: { authorization },
    payload,
  };
  const response = await app.inject(request);
  if (response.statusCode !== 200)
  {
    const refusal = refusalBody.parse(JSON.parse(response.payload));
    throw new Error(refusal.reason);
  }
  const checked = resultBody.parse(JSON.parse(response.payload));
  return checked.resultJson;
}

/** Start every page from the registration that issued this installation lease. */
function installationJob(silo: string, serverId: string, saved: StoredEvent): CatalogueJob
{
  return {
    operation: CatalogueOperation.Install,
    silo,
    serverId,
    registrationId: saved.event.id,
    registrationSequence: saved.sequence,
    policyRevision: saved.sequence,
  };
}

/** Limit each temporary installation identity to one registered server and live request. */
export function installWorker(
  app: FastifyInstance,
  store: EventStore,
  silo: string,
  access: CatalogueAccess,
)
{
  const leases = new Map<string, InstallationLease>();

  registerInstallationRoute(app, store, silo, access, leases);

  /** Ignore a completed registration and send hosted installations to their image reviewer. */
  async function discover(serverId: string): Promise<void>
  {
    const rows = await history(store, `mcp-${serverId}`, silo);
    if (rows.length !== 1 || rows[0]?.event.type !== ToolRegistrationEventType.Registered)
      return;
    const registration = registrationSource.parse(rows[0].event.data);
    if (registration.kind === ToolServerSource.Hosted)
    {
      await reviewHostedRegistration(store, silo, serverId, rows[0]);
      return;
    }

    const nonce = randomBytes(installationKeyBytes);
    const authorization = `Bearer ${nonce.toString('hex')}`;
    const controller = new AbortController();
    const job = installationJob(silo, serverId, rows[0]);
    const lease = { job, signal: controller.signal };
    leases.set(authorization, lease);
    const deadline = Promise.withResolvers<never>();

    /** Cancel the upstream request even if it stalls while resolving the tool address. */
    function expire()
    {
      controller.abort();
      deadline.reject(new Error(discoveryTimeout));
    }

    const requestPage = readCataloguePage.bind(undefined, app, serverId, authorization);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try
    {
      timer = setTimeout(expire, access.network.deadlineMs ?? defaultDeadlineMs);
      const pending = [discoverInventory(requestPage), deadline.promise];
      const inventory = await Promise.race(pending);
      // Keep the credential-free connection stable across worker retries and replay.
      const data = {
        serverId,
        ...inventory,
        connectionId: `installed-${serverId}`,
        accountMode: ToolAccountMode.None,
      };
      const event = envelope(silo, `mcp-${serverId}`, ToolDiscoveryEventType.Discovered, data,
        `${rows[0].event.id}-discovery`);
      const command = { event, expectedSequence: rows[0].sequence };
      const result = await store.append(command);
      if (!completedWrites.has(result.status))
        throw new Error(appendUnavailable);
    }
    catch (cause)
    {
      const failure = cause instanceof Error ? cause : undefined;
      if (failure?.message === appendUnavailable)
        throw failure;
      const reason = discoveryFailure(failure);
      const data = { serverId, reason };
      const event = envelope(silo, `mcp-${serverId}`, 'mcp.server_rejected', data,
        `${rows[0].event.id}-discovery`);
      const command = { event, expectedSequence: rows[0].sequence };
      const result = await store.append(command);
      if (!completedWrites.has(result.status))
        throw new Error(appendUnavailable, { cause });
    }
    finally
    {
      clearTimeout(timer);
      controller.abort();
      leases.delete(authorization);
    }
  }

  const start = startReconciliation.bind(undefined, app, store, silo, discover);
  return { discover, start };
}

/** Record only the discovery deadline or one of the failures safe for an administrator. */
function discoveryFailure(error: Error | undefined): string
{
  if (error && (reasons.has(error.message) || error.message === discoveryTimeout))
    return error.message;
  return InventoryFailure.Protocol;
}

const reconciliationIntervalMs = 1000;
const maximumReportedCauses = 8;

/** Keep the diagnostic labels independent of exception text and personal data. */
const ReconciliationFailure = {
  /** The event store did not answer the read. */
  Store: 'event_store_unavailable',
  /** The stored registration could not be checked. */
  Registration: 'invalid_registration',
  /** A discovery outcome could not be saved. */
  Append: 'discovery_append_unavailable',
  /** A read attempted to cross the silo boundary. */
  Silo: 'wrong_silo',
  /** No safe label describes the cause. */
  Unclassified: 'unclassified',
} as const;

/** Catch up unfinished registrations without running installation during projection replay. */
function startReconciliation(
  app: FastifyInstance,
  store: EventStore,
  silo: string,
  discover: (serverId: string) => Promise<void>,
)
{
  let active: Promise<void> | undefined;
  let stopped = false;
  let position = 0;

  /** Advance only after discovery succeeds so an interrupted registration is checked again. */
  async function run()
  {
    for await (const row of store.readStream('mcp-*', position + 1))
    {
      if (stopped)
        return;

      if (row.event.silo === silo && row.event.type === ToolRegistrationEventType.Registered)
      {
        const data = registrationData.parse(row.event.data);
        if (data.kind === ToolServerSource.Remote || data.kind === ToolServerSource.Hosted)
          await discover(data.serverId);
      }
      position = row.sequence;
    }
  }

  /** Keep the failed position for the next poll and report only fixed diagnostic labels. */
  async function checkRegistrations()
  {
    try
    {
      await run();
    }
    catch (error)
    {
      const causes = reconciliationCauses(error instanceof Error ? error : undefined);
      const details = { event: 'mcp.install_reconciliation_failed', causes };
      app.log.error(details, 'MCP install reconciliation unavailable');
    }
  }

  /** Let the next tick resume from the last completed registration. */
  function finished()
  {
    active = undefined;
  }

  /** Keep only one catch-up read running at a time. */
  function tick()
  {
    if (active)
      return;
    const running = checkRegistrations();
    active = running.finally(finished);
  }
  const timer = setInterval(tick, reconciliationIntervalMs);
  timer.unref();

  /** Finish the active check before the server releases its event store connection. */
  async function close()
  {
    stopped = true;
    clearInterval(timer);
    await active;
  }
  app.addHook('onClose', close);
}

/** Stop at a repeated error and never include a token or message in a log entry. */
function reconciliationCauses(error: Error | undefined): string[]
{
  const causes: string[] = [];
  const seen = new Set<Error>();
  let current = error;
  while (current && !seen.has(current) && causes.length < maximumReportedCauses)
  {
    seen.add(current);
    causes.push(reconciliationCause(current));
    current = current.cause instanceof Error ? current.cause : undefined;
  }
  if (causes.length === 0)
    causes.push(ReconciliationFailure.Unclassified);

  return causes;
}

/** Classify recognised failures without propagating private exception details. */
function reconciliationCause(error: Error): string
{
  if (isEventStoreUnavailable(error))
    return ReconciliationFailure.Store;
  if (error instanceof z.ZodError)
    return ReconciliationFailure.Registration;
  if (error.message === appendUnavailable)
    return ReconciliationFailure.Append;
  if (error.message === wrongSilo)
    return ReconciliationFailure.Silo;

  return ReconciliationFailure.Unclassified;
}
