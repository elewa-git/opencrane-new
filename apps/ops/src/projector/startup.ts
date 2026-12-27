/** @file Initialise live read tables in order and poll until the Ops launcher stops. */
import { setTimeout as delay } from 'node:timers/promises';

import { addonRequests } from '@opencrane/projections-tools-addons';
import { childRequests } from '@opencrane/projections-conversations-children';
import { connectionProfiles } from '@opencrane/projections-connections-profiles';
import type { Db } from '@opencrane/projections/db';
import { egressPolicy } from '@opencrane/projections-egress';
import { groups } from '@opencrane/projections-people-groups';
import { initialiseMemoryProjectionSchema } from '@opencrane/projections-memory-maintenance/database';
import { modelAccess } from '@opencrane/projections-models-access';
import { personalSettings } from '@opencrane/projections-people-settings';
import { providers } from '@opencrane/projections-models-providers';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { EventSource } from '@opencrane/projections/models/event-source';
import type { Projection } from '@opencrane/projections/models/projection';
import { personalToolPermissions } from '@opencrane/projections-tools-permissions';

import { WorkerMode } from '../worker/modes.ts';
import { createLiveProjectionRunner } from './projection-reader.ts';
import type { ProjectionStartup } from './startup.types.ts';

/** Serialise setup with any other worker creating tables in the same database. */
const setupLock = 'initialise';

/** Wait between completed polls, in milliseconds. */
const pollIntervalMs = 100;

/** Keep related tables in the same order for both setup and live updates. */
function companionTables(mode: ProjectionStartup['mode']): readonly Projection[]
{
  if (mode === WorkerMode.Members)
    return [personalSettings, groups, providers, modelAccess, egressPolicy];
  if (mode === WorkerMode.Catalogue)
    return [connectionProfiles, addonRequests, personalToolPermissions];
  if (mode === WorkerMode.Conversations)
    return [childRequests];
  return [];
}

/** Initialise this worker's tables and poll for new events until shutdown or drain failure. */
export async function runProjectionWorker(
  projection: Projection, store: EventSource, startup: ProjectionStartup,
): Promise<void>
{
  const { mode, logger, database, signal, prepareMemorySchema, prepareBudgets } = startup;
  const run = createLiveProjectionRunner(database, store, logger, signal);
  const companions = companionTables(mode);

  /** Create the private Memory schema under the main table lock when configured. */
  async function initialiseProjection(locked: Db)
  {
    if (prepareMemorySchema)
      await initialiseMemoryProjectionSchema(locked);
    const runner = new ProjectionRunner(locked, store, logger);
    await runner.initialise(projection);
  }

  /** Create related tables as the worker because the server can only read them. */
  async function initialiseCompanions(locked: Db)
  {
    const runner = new ProjectionRunner(locked, store, logger);
    for (const table of companions)
      await runner.initialise(table);
  }

  await database.lock!(setupLock, initialiseProjection);
  if (companions.length)
    await database.lock!(setupLock, initialiseCompanions);
  if (mode === WorkerMode.Budgets)
    await prepareBudgets(database, store, logger);

  const options = { signal };
  while (!signal.aborted) {
    await run(projection);
    for (const table of companions)
      await run(table);
    await delay(pollIntervalMs, undefined, options);
  }
}
