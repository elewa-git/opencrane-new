/** @file Align two nightly memory scans at the same saved position in the event log. */
import { once } from 'node:events';

import { connectEventStore } from '@opencrane/event-store/jetstream';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';

import { scanNightlyMemory } from '../../../src/nightly-memory.ts';

const connection = await connectEventStore();

/** Let a dropped connection fail the child process and the parent test. */
function databaseFailed(error: Error)
{
  throw error;
}
const database = connectProjectionDb(process.env['NIGHTLY_TEST_DATABASE']!, databaseFailed);
const store = connection.store;
const originalHead = store.head.bind(store);

/** Listen before signalling readiness so a fast parent cannot release us too early. */
async function waitForRelease(): Promise<void>
{
  await once(process, 'message');
}

/** Read the real event position and pause until both scans have caught up. */
async function capturedHead()
{
  const position = await originalHead();
  const release = waitForRelease();
  process.send?.('ready');
  await release;
  return position;
}
store.head = capturedHead;
try {
  const occurrence = new Date('2026-10-12T02:00:00Z');
  /** Use the same nightly occurrence in both processes. */
  function selectedTime()
  {
    return occurrence;
  }
  await scanNightlyMemory(database.db, store, 'test', occurrence, selectedTime);
} finally {
  await database.close();
  await connection.close();
  process.disconnect();
}
