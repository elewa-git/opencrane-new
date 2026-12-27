import { afterEach, beforeEach, expect, it } from 'vitest';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { createLogger } from '@opencrane/observability';
import { providerRoutinePresence } from '../src/provider-routine-presence.ts';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { routines } from '../src/routines.ts';
import { database } from '@opencrane/projections-database/testing';

const logger = createLogger('routine-presence', { level: 'silent' });
let storage: Awaited<ReturnType<typeof database>>;
let nats: Awaited<ReturnType<typeof natsFixture>>;
let runner: ProjectionRunner;

async function setup() {
  storage = await database('pglite');
  nats = await natsFixture();
  runner = new ProjectionRunner(storage.db, nats.reader, logger);
  await runner.initialise(routines);
}

async function cleanup() {
  await nats?.close();
  await storage?.close();
}

beforeEach(setup);
afterEach(cleanup);

function readPresence(silo = 'test') {
  return providerRoutinePresence(nats.store, storage.db, silo, performance.now() + 10_000);
}

async function requiresCurrentProjection() {
  const empty = await readPresence();
  expect(empty).toMatchObject({ status: 'absent', position: 0, generation: 0 });

  await nats.seed([event('joined')]);
  await runner.run(routines);
  expect(await empty.checkCurrent(performance.now() + 10_000)).toBe(true);

  const paused = event('paused', 'routine-orders', 'routine.paused');
  const data = { routineId: 'orders', pausedBy: 'admin' };
  const saved = { ...paused, data };
  await nats.seed([saved]);
  expect(await empty.checkCurrent(performance.now() + 10_000)).toBe(false);
  await expect(readPresence()).rejects.toThrow('Routine presence unavailable');

  await runner.run(routines);
  const current = await readPresence();
  expect(current).toMatchObject({ status: 'unsupported', position: 2, generation: 0 });
  const other = await readPresence('other');
  expect(other).toMatchObject({ status: 'absent', position: 2, generation: 0 });
}

it('distinguishes lag, saved routines and absence in the requested silo', requiresCurrentProjection);

async function requiresStableGeneration() {
  const initial = await readPresence();
  await runner.rebuild(routines);
  expect(await initial.checkCurrent(performance.now() + 10_000)).toBe(false);
  const current = await readPresence();
  expect(current).toMatchObject({ status: 'absent', position: 0, generation: 1 });

  await storage.db.query("DELETE FROM projection_checkpoints WHERE name = 'routines'");
  await expect(readPresence()).rejects.toThrow();
  await expect(current.checkCurrent(performance.now() + 10_000)).rejects.toThrow();
}

it('invalidates a proof after a rebuild and rejects a missing checkpoint', requiresStableGeneration);
