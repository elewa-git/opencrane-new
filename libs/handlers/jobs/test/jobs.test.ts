/** @file Check both failure reports and cancellation against a disposable PostgreSQL queue. */
import { afterEach, beforeEach, expect, it } from 'vitest';

import { database } from '@opencrane/projections/testing';

import { cancelFailedJob, failedJobSummaries, listFailedJobs } from '../src/jobs.ts';

let storage: Awaited<ReturnType<typeof database>>;

const lastQueue = '00000000-0000-4000-8000-000000000001';
const newest = '00000000-0000-4000-8000-000000000002';
const oldest = '00000000-0000-4000-8000-000000000003';
const diagnostic = '00000000-0000-4000-8000-000000000004';
const active = '00000000-0000-4000-8000-000000000005';

async function prepareJobs()
{
  storage = await database('pg');
  const db = storage.db;
  await db.query('CREATE SCHEMA pgboss');
  await db.query(`CREATE TABLE pgboss.job (
    id uuid, name text, singleton_key text, retry_count integer, output jsonb,
    state text, created_on timestamptz, completed_on timestamptz
  )`);
  const entries = `INSERT INTO pgboss.job VALUES
    ($1, 'zulu',  'last', 3, null, 'failed', '2026-01-03', null),
    ($2, 'alpha', 'next', 2, '{"reason":"offline"}', 'failed', '2026-01-02', null),
    ($3, 'alpha', null, 1, '"timeout"', 'failed', '2026-01-01', null),
    ($4, 'alpha-dead', 'copy', 0, null, 'failed', '2026-01-01', null),
    ($5, 'alpha', 'running', 0, null, 'active', '2026-01-01', null)`;
  const ids = [lastQueue, newest, oldest, diagnostic, active];
  await db.query(entries, ids);
}

async function closeQueue()
{
  await storage.close();
}

beforeEach(prepareJobs);
afterEach(closeQueue);

async function compareReports()
{
  const details = await listFailedJobs(storage.db);
  const serviceOffline = 'offline';
  const expected = [
    { id: oldest, name: 'alpha', stream: null, retry_count: 1, output: 'timeout' },
    { id: newest, name: 'alpha', stream: 'next', retry_count: 2, output: { reason: serviceOffline } },
    { id: lastQueue, name: 'zulu', stream: 'last', retry_count: 3, output: null },
  ];
  const report = expect(details);
  report.toEqual(expected);

  const short = await failedJobSummaries(storage.db);
  const summaries = [
    { id: oldest, name: 'alpha', stream: null },
    { id: newest, name: 'alpha', stream: 'next' },
    { id: lastQueue, name: 'zulu', stream: 'last' },
  ];
  const upgrade = expect(short);
  upgrade.toEqual(summaries);
}

it('sorts by queue then creation time and keeps failure details out of upgrades', compareReports);

async function cancelOriginal()
{
  const cancelled = await cancelFailedJob(storage.db, newest);
  const receipt = expect(cancelled);
  const expected = { id: newest, name: 'alpha' };
  receipt.toEqual(expected);

  for (const id of [newest, diagnostic, active]) {
    const attempt = cancelFailedJob(storage.db, id);
    const refusal = expect(attempt);
    await refusal.rejects.toThrow('No failed job was found with that id');
  }

  const result = await storage.db.query<{ id: string }>(
    "SELECT id FROM pgboss.job WHERE state = 'cancelled' AND completed_on IS NOT NULL",
  );
  const changed = expect(result.rows);
  const onlyOriginal = [{ id: newest }];
  changed.toEqual(onlyOriginal);
}

it('marks the failed original once and leaves active jobs and copies alone', cancelOriginal);
