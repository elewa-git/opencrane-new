/** @file Check each registered tool server and record the result for administrator review. */
import { randomBytes } from 'node:crypto';
import type { FastifyBodyParser, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { envelope, history, isEventStoreUnavailable, type EventStore } from '@opencrane/event-store';
import { losslessJson } from '@opencrane/events/lossless-json';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import type { RemoteNetwork } from '@opencrane/isolation';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { reviewHostedRegistration } from '@opencrane/tools-catalogue/hosted-registration-review';
import { discoverInventory } from '@opencrane/tools-discovery/inventory';
import { maximumRequestBytes, remoteRequest } from '@opencrane/tools-discovery/remote';
import { InventoryFailure } from '@opencrane/tools-discovery/types';
import { discoveryRequestSchema } from '@opencrane/tools-discovery/validation';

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

/** Limit each temporary installation identity to one registered server and live request. */
export function installWorker(
  app: FastifyInstance,
  store: EventStore,
  silo: string,
  network: RemoteNetwork = {},
)
{
  const leases = new Map<string, { serverId: string; signal: AbortSignal }>();

  /** Send only a permitted read to the address saved during registration. */
  async function requestTools(req: FastifyRequest, reply: FastifyReply)
  {
    const lease = leases.get(req.headers.authorization ?? '');
    const { serverId } = serverParams.parse(req.params);
    if (!lease || lease.serverId !== serverId || lease.signal.aborted)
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

      const data = remoteAddress.parse(rows[0].event.data);
      return await remoteRequest(data.locator, command.method, command.cursor, network, lease.signal);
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

  /** Ignore a completed registration and send hosted installations to their image reviewer. */
  async function discover(serverId: string) {
    const rows = await history(store, `mcp-${serverId}`, silo);
    if (rows.length !== 1 || rows[0]?.event.type !== ToolRegistrationEventType.Registered)
      return;
    const registration = registrationSource.parse(rows[0].event.data);
    if (registration.kind === ToolServerSource.Hosted) {
      await reviewHostedRegistration(store, silo, serverId, rows[0]);
      return;
    }
    const authorization = `Bearer ${randomBytes(32).toString('hex')}`;
    const controller = new AbortController();
    leases.set(authorization, { serverId, signal: controller.signal });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('discovery_timeout')); }, network.deadlineMs ?? 30_000);
      });
      const run = () => discoverInventory(async (method, cursor) => {
        const response = await app.inject({ method: 'POST', url: `/internal/mcp/${serverId}`, headers: { authorization }, payload: { method, ...(cursor ? { cursor } : {}) } });
        if (response.statusCode !== 200) throw new Error(response.json<{ reason: string }>().reason);
        return response.json<{ resultJson: string }>().resultJson;
      });
      const inventory = await Promise.race([run(), deadline]);
      // Keep the credential-free connection stable across worker retries and replay.
      const data = { serverId, ...inventory,
        connectionId: `installed-${serverId}`, accountMode: ToolAccountMode.None };
      const discovered = envelope(silo, `mcp-${serverId}`, 'mcp.server_discovered', data,
        `${rows[0].event.id}-discovery`);
      const result = await store.append({ event: discovered, expectedSequence: rows[0].sequence });
      if (result.status !== 'appended' && result.status !== 'conflict') throw new Error('Discovery append unavailable');
    } catch (error) {
      if (error instanceof Error && error.message === 'Discovery append unavailable') throw error;
      const reason = error instanceof Error && (reasons.has(error.message) || error.message === 'discovery_timeout') ? error.message : InventoryFailure.Protocol;
      const result = await store.append({ event: envelope(silo, `mcp-${serverId}`, 'mcp.server_rejected', { serverId, reason }, `${rows[0].event.id}-discovery`), expectedSequence: rows[0].sequence });
      if (result.status !== 'appended' && result.status !== 'conflict') throw new Error('Discovery append unavailable', { cause: error });
    } finally { clearTimeout(timer); controller.abort(); leases.delete(authorization); }
  }
  const start = startReconciliation.bind(undefined, app, store, silo, discover);
  return { discover, start };
}

function startReconciliation(app: FastifyInstance, store: EventStore, silo: string,
  discover: (serverId: string) => Promise<void>) {
  let active: Promise<void> | undefined;
  let stopped = false;
  let position = 0;
  // Reconcile only unfinished registrations. Rebuilding projections never runs this worker.
  async function run() {
    for await (const row of store.readStream('mcp-*', position + 1)) {
      if (stopped) {
        return;
      }
      if (row.event.silo === silo && row.event.type === ToolRegistrationEventType.Registered) {
        const data = registrationData.parse(row.event.data);
        if (data.kind === ToolServerSource.Remote || data.kind === ToolServerSource.Hosted) {
          await discover(data.serverId);
        }
      }
      // Advance only after discovery succeeds so an interrupted registration is checked again.
      position = row.sequence;
    }
  }
  function logFailure(error: unknown) {
    const causes = reconciliationCauses(error);
    const details = { event: 'mcp.install_reconciliation_failed', causes };
    app.log.error(details, 'MCP install reconciliation unavailable');
  }
  function finished() {
    active = undefined;
  }
  function tick() {
    if (!active) {
      const running = run();
      const logged = running.catch(logFailure);
      active = logged.finally(finished);
    }
  }
  const timer = setInterval(tick, 1000);
  timer.unref();
  async function close() {
    stopped = true;
    clearInterval(timer);
    await active;
  }
  app.addHook('onClose', close);
}

function reconciliationCauses(error: unknown): string[] {
  const causes: string[] = [];
  const seen = new Set<Error>();
  let current = error;
  // Keep causal order using fixed labels. Exception messages and fields may contain credentials.
  while (current instanceof Error && !seen.has(current) && causes.length < 8) {
    seen.add(current);
    causes.push(reconciliationCause(current));
    current = current.cause;
  }
  if (causes.length === 0) {
    causes.push('unclassified');
  }
  return causes;
}

function reconciliationCause(error: Error): string {
  if (isEventStoreUnavailable(error)) {
    return 'event_store_unavailable';
  }
  if (error instanceof z.ZodError) {
    return 'invalid_registration';
  }
  if (error.message === 'Discovery append unavailable') {
    return 'discovery_append_unavailable';
  }
  if (error.message === 'Wrong silo') {
    return 'wrong_silo';
  }
  return 'unclassified';
}
