/** @file Initialise live read tables in order and poll until the Ops launcher stops. */
import { setTimeout as delay } from 'node:timers/promises';

import { addonRequests } from '@opencrane/projections/addon-requests';
import { childRequests } from '@opencrane/projections/child-requests';
import { connectionProfiles } from '@opencrane/projections/connection-profiles';
import type { Db } from '@opencrane/projections/db';
import { egressPolicy } from '@opencrane/projections/egress-policy';
import { groups } from '@opencrane/projections/groups';
import { initialiseMemoryProjectionSchema } from '@opencrane/projections/memory-database';
import { modelAccess } from '@opencrane/projections/model-access';
import { personalSettings } from '@opencrane/projections/personal-settings';
import { providers } from '@opencrane/projections/providers';
import { ProjectionRunner, type EventSource, type Projection } from '@opencrane/projections/runner';
import { personalToolPermissions } from '@opencrane/projections/tool-permissions';

import { WorkerMode } from '../worker/modes.ts';
import { createLiveProjectionRunner } from './projection-reader.ts';
import type { ProjectionStartup } from './startup.types.ts';

/** Initialise this worker's tables and poll for new events until shutdown or drain failure. */
async function runProjectionWorker(
  projection: Projection, store: EventSource, startup: ProjectionStartup,
) {
  const { mode, logger, database, signal, prepareMemorySchema, prepareBudgets } = startup;
  const run = createLiveProjectionRunner(database, store, logger, signal);
  // Hold the database lock while creating shared tables. Other workers may start together.
  async function initialiseProjection(locked: Db) {
    if (prepareMemorySchema) {
      await initialiseMemoryProjectionSchema(locked);
    }
    const lockedRunner = new ProjectionRunner(locked, store, logger);
    await lockedRunner.initialise(projection);
  }
  await database.lock!('initialise', initialiseProjection);
  async function initialiseGroups(locked: Db) {
    const groupRunner = new ProjectionRunner(locked, store, logger);
    await groupRunner.initialise(personalSettings);
    await groupRunner.initialise(groups);
    await groupRunner.initialise(providers);
    await groupRunner.initialise(modelAccess);
    await groupRunner.initialise(egressPolicy);
  }
  if (mode === WorkerMode.Members) {
    await database.lock!('initialise', initialiseGroups);
  }
  async function initialiseConnectionProfiles(locked: Db) {
    const profileRunner = new ProjectionRunner(locked, store, logger);
    await profileRunner.initialise(connectionProfiles);
    await profileRunner.initialise(addonRequests);
    await profileRunner.initialise(personalToolPermissions);
  }
  if (mode === WorkerMode.Catalogue) {
    await database.lock!('initialise', initialiseConnectionProfiles);
  }
  if (mode === WorkerMode.Conversations) {
    // Build this table with the writer account; the server can only read projections.
    async function initialiseChildRequests(locked: Db) {
      const childRunner = new ProjectionRunner(locked, store, logger);
      await childRunner.initialise(childRequests);
    }
    await database.lock!('initialise', initialiseChildRequests);
  }
  if (mode === WorkerMode.Budgets) {
    await prepareBudgets(database, store, logger);
  }
  while (!signal.aborted) {
    await run(projection);
    if (mode === WorkerMode.Catalogue) {
      await run(connectionProfiles);
      await run(addonRequests);
      await run(personalToolPermissions);
    }
    if (mode === WorkerMode.Conversations) {
      await run(childRequests);
    }
    if (mode === WorkerMode.Members) {
      await run(personalSettings);
      await run(groups);
      await run(providers);
      await run(modelAccess);
      await run(egressPolicy);
    }
    await delay(100, undefined, { signal });
  }
}

export { runProjectionWorker };
