/** @file Refresh reviewed remote tools while the silo holds the dispatch lease. */
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store';
import {
  isMemoryPolicyInstallation,
  memoryPolicyLocator,
  memoryPolicyServerId,
  personalMemoryCatalogue,
} from '@opencrane/events/memory-recall';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import type { RemoteNetwork } from '@opencrane/isolation';
import { readCatalogueState } from '@opencrane/models';
import type { Query } from '@opencrane/projections';
import { discoverInventory } from '@opencrane/tools-discovery/inventory';
import { remoteRequest } from '@opencrane/tools-discovery/remote';
import type { InventoryMethod } from '@opencrane/tools-discovery/types';

import { mcpCatalogueWatch } from './mcp-catalogue-watch.ts';

const membershipIntervalMs = 1000;
const membershipDeadlineMs = 1000;
const catalogueDeadlineMs = 30_000;
const rowsUnavailable = 'Catalogue rows unavailable';
const remoteSource = z.literal(ToolServerSource.Remote);

const candidateFields = {
  silo: z.string(),
  server_id: recordIdSchema,
  source_kind: remoteSource,
};
const candidate = z.object(candidateFields);
type CatalogueRow = z.input<typeof candidate>;
const registrationFields = {
  serverId: recordIdSchema,
  kind: remoteSource,
  locator: z.string(),
};
const registration = z.object(registrationFields);

/** Check the current silo’s remote tools while this process holds leadership. */
export function remoteCatalogueWatch(db: Query, store: EventStore, silo: string,
  requireLeader: () => Promise<void>, network: RemoteNetwork = {})
{
  const lifecycle = new AbortController();
  let active: Promise<string[]> | undefined;
  let nextRead = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reportError: ((error: Error) => void) | undefined;
  const capture = captureRemoteCatalogue.bind(undefined, store, silo, network);
  const initialServers: string[] = [];
  const options = { serverIds: initialServers, capture, requireLeader };
  const watch = mcpCatalogueWatch(store, silo, options);

  const readRows = readCatalogueRows.bind(undefined, db, silo, requireLeader, lifecycle.signal);

  /** Reschedule healthy servers even when another server fails. */
  function checkServer(serverId: string)
  {
    const checking = watch.checkDue(serverId);
    // Schedule healthy servers again even if another capture has rejected the batch.
    return checking.finally(schedule);
  }

  /** Check the current servers together so a slow service cannot delay the others. */
  function checkServers(serverIds: string[])
  {
    const checks = serverIds.map(checkServer);
    return Promise.all(checks);
  }

  /** Allow the next membership check after the current read settles. */
  function finished()
  {
    active = undefined;
    nextRead = Date.now() + membershipIntervalMs;
    schedule();
  }

  /** Share one membership read between callers and refuse work after shutdown. */
  function check()
  {
    if (lifecycle.signal.aborted) {
      return Promise.reject(new Error('Catalogue watch stopped'));
    }
    if (!active) {
      const reading = refreshMembership(readRows, watch, silo, lifecycle.signal);
      active = reading.finally(finished);
    }
    const checking = active.then(checkServers);
    return checking.finally(schedule);
  }

  /** Check due entries without blocking the rest of the models process. */
  function tick(onError: (error: Error) => void)
  {
    reportError = onError;
    const next = Math.min(nextRead, watch.nextCheckAt());
    if (!lifecycle.signal.aborted && !active && Date.now() >= next) {
      void checkAndReport(check, onError);
    }
    schedule();
  }

  /** Report later check failures through the same callback as the first check. */
  function poll()
  {
    if (reportError) {
      tick(reportError);
    }
  }

  /** Wake for the next membership read or the first catalogue that needs checking. */
  function schedule()
  {
    clearTimeout(timer);
    if (lifecycle.signal.aborted || active || !reportError) {
      return;
    }
    // Check short-lived catalogue entries even while the models loop is doing other work.
    const next = Math.min(nextRead, watch.nextCheckAt());
    const delayMs = Math.max(1, next - Date.now());
    timer = setTimeout(poll, delayMs);
  }

  /** Stop further checks and cancel the current capture when the host shuts down. */
  function close()
  {
    lifecycle.abort();
    clearTimeout(timer);
    watch.close();
  }
  return { check, tick, requireCurrent: watch.requireCurrent, close };
}

/** Hold all calls when the list of current servers cannot be trusted. */
async function refreshMembership(
  readRows: () => Promise<{ rows: CatalogueRow[] }>,
  watch: Pick<ReturnType<typeof mcpCatalogueWatch>, 'reconcile'>,
  silo: string,
  signal: AbortSignal,
)
{
  let serverIds: string[];
  try {
    const result = await readRows();
    serverIds = serverIdsFromRows(result.rows, silo, signal);
  } catch (cause) {
    await watch.reconcile([]);
    const errorOptions = { cause };
    throw new Error(rowsUnavailable, errorOptions);
  }
  await watch.reconcile(serverIds);
  return serverIds;
}

/** Keep the cause when a client rejects a check without an Error object. */
async function checkAndReport(
  check: () => Promise<void[]>,
  onError: (error: Error) => void,
)
{
  try
  {
    await check();
  }
  catch (cause)
  {
    if (cause instanceof Error)
      onError(cause);
    else
      onError(new Error('Catalogue check unavailable', { cause }));
  }
}

/** Use the saved installation to choose local Memory definitions or remote discovery. */
async function captureRemoteCatalogue(store: EventStore, silo: string, network: RemoteNetwork,
  serverId: string, signal: AbortSignal)
{
  const deadline = performance.now() + catalogueDeadlineMs;
  const state = await readCatalogueState(store, silo, serverId, deadline);
  const saved = state.registration;
  const source = registration.parse(saved?.event.data);
  // Renew the bundled Memory definitions locally because its locator is not a remote server.
  // Check its installation record first so an unrelated registration cannot use this path.
  if (serverId === memoryPolicyServerId) {
    if (!saved || !isMemoryPolicyInstallation(saved.event) ||
        source.locator !== memoryPolicyLocator) {
      throw new Error('Memory policy registration unavailable');
    }
    signal.throwIfAborted();
    return personalMemoryCatalogue();
  }
  const policy = state.policy;
  const accountMode = policy.accountMode;
  if (source.serverId !== serverId || !policy.connectionId ||
      (accountMode !== ToolAccountMode.None && accountMode !== ToolAccountMode.Personal)) {
    throw new Error('Remote catalogue unavailable');
  }

  /** Check cancellation before sending the next page request. */
  async function call(method: InventoryMethod, cursor?: string)
  {
    signal.throwIfAborted();
    const reply = await remoteRequest(source.locator, method, cursor, network, signal);
    return reply.resultJson;
  }
  const inventory = await discoverInventory(call);
  return { ...inventory, serverId, connectionId: policy.connectionId, accountMode };
}

/** Give the leadership check and server query a shared deadline. */
async function readCatalogueRows(db: Query, silo: string, requireLeader: () => Promise<void>,
  signal: AbortSignal)
{
  const timeout = Promise.withResolvers<never>();
  let expired = false;
  /** Ignore any server list that arrives after the deadline. */
  function expire()
  {
    expired = true;
    timeout.reject(new Error(rowsUnavailable));
  }

  /** Confirm leadership before reading this silo’s registered services. */
  async function read()
  {
    await requireLeader();
    if (expired || signal.aborted) {
      throw new Error(rowsUnavailable);
    }
    return db.query<CatalogueRow>(`SELECT silo, server_id, source_kind FROM mcp_catalogue
      WHERE silo = $1 AND source_kind = 'remote' AND tool_count IS NOT NULL
      ORDER BY server_id LIMIT 32`, [silo]);
  }
  const deadline = setTimeout(expire, membershipDeadlineMs);
  try {
    // Ignore a late query result so it cannot restore membership after a timeout.
    const reading = read();
    const results = [reading, timeout.promise];
    return await Promise.race(results);
  } finally {
    clearTimeout(deadline);
  }
}

/** Refuse the whole list if it contains another silo’s server. */
function serverIdsFromRows(rows: CatalogueRow[], silo: string, signal: AbortSignal)
{
  if (signal.aborted) {
    throw new Error(rowsUnavailable);
  }
  const serverIds: string[] = [];
  for (const raw of rows) {
    const row = candidate.parse(raw);
    if (row.silo !== silo) {
      throw new Error('Catalogue silo mismatch');
    }
    serverIds.push(row.server_id);
  }
  return serverIds;
}
