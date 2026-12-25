/** @file Check the order of live table setup, lock release and the first poll. */
import { afterEach, expect, it, vi } from 'vitest';

import { createLogger } from '@opencrane/observability';
import type { Db } from '@opencrane/projections/db';
import { ProjectionRunner, type EventSource, type Projection } from '@opencrane/projections/runner';

import { workerProjection } from '../../src/projector/selection.ts';
import type { ProjectionSelection } from '../../src/projector/selection.types.ts';
import { runProjectionWorker } from '../../src/projector/startup.ts';
import type { ProjectionStartup } from '../../src/projector/startup.types.ts';
import { workerMode } from '../../src/worker/modes.ts';

// Supply the documented command-line arguments independently of the launcher.
const argument = {
  members: 'members',
  catalogue: 'mcp-catalogue',
  conversations: 'conversations',
  files: 'files',
} as const;

const cases = [
  {
    mode: argument.members,
    tables: ['personal-settings', 'groups', 'providers', 'model-access', 'egress-policy'],
  },
  {
    mode: argument.catalogue,
    tables: ['connection-profiles', 'addon-requests', 'personal-tool-permissions'],
  },
  { mode: argument.conversations, tables: ['child-requests-v4'] },
  { mode: argument.files, tables: [] },
] as const;

function unexpected(): never
{
  throw new Error('The recording runner should not touch storage');
}

function restore()
{
  vi.restoreAllMocks();
}
afterEach(restore);

function recordStartup(mode: ProjectionStartup['mode'], prepareMemorySchema = false)
{
  const calls: string[] = [];
  const stop = new AbortController();

  async function lock<Result>(name: string, work: (locked: Db) => Promise<Result>)
  {
    calls.push(`lock ${name}`);
    try {
      return await work(database);
    } finally {
      calls.push('release');
    }
  }

  function query(sql: string)
  {
    const statement = sql.replace(/\s+/gu, ' ');
    calls.push(statement);
    return Promise.resolve({ rows: [] });
  }

  function prepareBudgets()
  {
    calls.push('budget setup');
    return Promise.resolve();
  }

  function initialise(table: Projection)
  {
    calls.push(`initialise ${table.name}`);
    return Promise.resolve();
  }

  function poll(table: Projection)
  {
    calls.push(`poll ${table.name}`);
    stop.abort();
    return Promise.resolve();
  }

  const database: Db = { lock, query, transaction: unexpected };
  const source: EventSource = { head: unexpected, subscribe: unexpected };
  const logger = createLogger('projector-test');
  const options: ProjectionStartup = {
    mode, database, logger, signal: stop.signal, prepareMemorySchema, prepareBudgets,
  };
  const main: Projection = { name: 'main', create: unexpected, drop: unexpected, apply: unexpected };
  const setup = vi.spyOn(ProjectionRunner.prototype, 'initialise');
  setup.mockImplementation(initialise);
  const run = vi.spyOn(ProjectionRunner.prototype, 'run');
  run.mockImplementation(poll);

  function start()
  {
    return runProjectionWorker(main, source, options);
  }

  return { calls, setup, start };
}

async function firstPoll(mode: ProjectionStartup['mode'], prepareMemorySchema = false)
{
  const recording = recordStartup(mode, prepareMemorySchema);
  const operation = recording.start();
  const interrupted = expect(operation);
  await interrupted.rejects.toHaveProperty('name', 'AbortError');
  return recording.calls;
}

async function checkOrder({ mode, tables }: typeof cases[number])
{
  const calls = await firstPoll(mode);
  const expected = ['lock initialise', 'initialise main', 'release'];
  if (tables.length) {
    expected.push('lock initialise');
    for (const table of tables)
      expected.push(`initialise ${table}`);
    expected.push('release');
  }
  expected.push('poll main');
  for (const table of tables)
    expected.push(`poll ${table}`);
  const recorded = expect(calls);
  recorded.toEqual(expected);
}

const checkEach = it.each(cases);
checkEach('initialises and polls $mode tables in the same order', checkOrder);

async function checkBudgets()
{
  const calls = await firstPoll('budgets');
  const expected = ['lock initialise', 'initialise main', 'release', 'budget setup', 'poll main'];
  const recorded = expect(calls);
  recorded.toEqual(expected);
}

it('prepares the budget owner after releasing the table lock and before polling',
  checkBudgets);

async function checkMemory()
{
  const calls = await firstPoll('memory', true);
  const expected = [
    'lock initialise',
    'CREATE SCHEMA IF NOT EXISTS opencrane_memory',
    'GRANT USAGE ON SCHEMA opencrane_memory TO server',
    'ALTER DEFAULT PRIVILEGES IN SCHEMA opencrane_memory GRANT SELECT ON TABLES TO server',
    'initialise main', 'release', 'poll main',
  ];
  const recorded = expect(calls);
  recorded.toEqual(expected);
}

it('creates private Memory tables under the same lock as the schema',
  checkMemory);

async function checkFailure()
{
  const recording = recordStartup('members');
  const cause = new Error('Could not create tables');
  recording.setup.mockRejectedValueOnce(cause);
  const operation = recording.start();
  const failure = expect(operation);
  await failure.rejects.toBe(cause);
  const recorded = expect(recording.calls);
  recorded.toEqual(['lock initialise', 'release']);
}

it('releases the lock and propagates the setup failure without polling',
  checkFailure);

// Exercise the same command as an operator, including names that differ from the table.
const selections = [
  ['members', 'members'],
  ['mcp-catalogue', 'mcp catalogue'],
  ['computers', 'computers'],
  ['budgets', 'injected budget table'],
  ['conversations', 'conversations'],
  ['audit', 'audit'],
  ['files', 'files'],
  ['delegations', 'delegations'],
  ['routines', 'routines'],
] as const;

const budgets: Projection = {
  name: 'injected budget table', create: unexpected, drop: unexpected, apply: unexpected,
};

function selectionFor(command: string)
{
  const mode = workerMode(command);
  const dispatcher = 'dispatcher';
  if (mode === dispatcher)
    throw new Error('A dispatcher does not select a table');
  const level = 'silent';
  const options = { level } as const;
  const logger = createLogger('selection-test', options);
  const settings: ProjectionSelection = { mode, logger, budgets, memoryDirectory: undefined };
  return settings;
}

function checkSelection(command: string, expectedTable: string)
{
  const settings = selectionFor(command);
  const table = workerProjection(settings);
  const selected = expect(table?.name);
  selected.toBe(expectedTable);
}

const checkTable = it.each(selections);
checkTable('selects the table for %s', checkSelection);

function checkUnavailableMemory()
{
  const settings = selectionFor('memory');
  const warning = vi.spyOn(settings.logger, 'warn');
  const table = workerProjection(settings);
  const selected = expect(table);
  selected.toBeUndefined();
  const logged = expect(warning);
  logged.toHaveBeenCalledWith('Memory reads unavailable: MEMORY_KEY_DIRECTORY is not configured');
}

it('keeps Memory unavailable without a key directory and explains why', checkUnavailableMemory);

function checkCommandFailure(argument: string | undefined)
{
  function select()
  {
    return workerMode(argument);
  }
  const failure = expect(select);
  const message = 'Expected one of: members, mcp-catalogue, computers, dispatcher, budgets, ' +
    'conversations, audit, files, memory, delegations, routines';
  failure.toThrow(message);
}

const invalidCommands = [undefined, 'invalid-mode', 'MEMBERS', ' members '];
const checkCommand = it.each(invalidCommands);
checkCommand('lists supported commands for %s before opening connections', checkCommandFailure);
