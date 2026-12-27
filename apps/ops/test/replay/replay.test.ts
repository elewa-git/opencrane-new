/** @file Check replay permissions and the projections rebuilt from saved history. */
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';
import { deleteStoreById, listRebuildStores } from '@opencrane/authz/client';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { databases, openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets } from '@opencrane/budgets-accounting';
import { readBudget } from '@opencrane/budgets-pages';
import { totals } from '@opencrane/budgets-replay/totals';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { BudgetEventType, BudgetScope } from '@opencrane/events-fields/budget';
import { createLogger } from '@opencrane/observability';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { replay } from '../../src/replay.ts';

const exec = promisify(execFile);

/** Expect the NATS error for a projection client that tries to publish. */
const connectionError = 'error';
const publishAttempt = 'publish';

/** Pin the saved policy that replay must restore after a manual change. */
const allowed = 'allow';

const recordedAt = new Date('2026-10-03T12:00:00.000Z');
const sales = { scope: BudgetScope.PayingGroup, scopeId: 'sales' };

/** Include an unsettled hold so the rebuilt balance has to account for both records. */
async function saveBudgetHistory(store: EventStore)
{
  async function append(type: string, payload: EventPayload)
  {
    const rows = await history(store, 'budget-test', 'test');
    const event = envelope('test', 'budget-test', type, payload, undefined, recordedAt);
    const expectedSequence = rows.at(-1)?.sequence ?? 0;
    const result = await store.append({ event, expectedSequence });
    const status = expect(result.status);
    status.toBe('appended');
  }

  const organisation = {
    scope: BudgetScope.Organisation, dailyCeilingCents: 3210, ceilingCents: 45678, setBy: 'owner',
  };
  await append(BudgetEventType.CeilingSet, organisation);
  await append(BudgetEventType.CeilingSet, { ...sales, ceilingCents: 100, setBy: 'owner' });
  const modelCall = {
    model: 'gpt-5-mini', priceTableId: 'openai-2026-10-02-eur95', computerId: 'computer',
    assistantId: 'assistant', requesterId: 'alice', conversationId: 'chat', turnId: 'turn',
    threadId: 'thread', contextDigest: '0'.repeat(64),
  };
  for (const reservationId of ['pending', 'settled']) {
    const reservation = {
      reservationId, permitId: reservationId, amountCents: 25,
      payingGroupId: 'sales', assistantId: 'assistant', modelCall,
    };
    await append(BudgetEventType.Reserved, reservation);
  }
  const settlement = { reservationId: 'settled', permitId: 'settled', settledCents: 9 };
  await append(BudgetEventType.Settled, settlement);
  return append;
}

/** Check the migration on the first start and again when there is new history to drain. */
async function upgradeLegacyBudget()
{
  const dbs = await databases();
  const nats = await natsFixture();
  const db = pgDb(dbs.queue);
  const silent = 'silent';
  const logger = createLogger('budget-upgrade-test', { level: silent });
  const runner = new ProjectionRunner(db, nats.reader, logger);
  const env = {
    ...process.env, ...nats.env('projection'),
    DATABASE_URL: String(dbs.queue.options.connectionString), LOG_LEVEL: silent,
  };

  function clock()
  {
    return recordedAt;
  }

  async function checkGeneration()
  {
    const sql = 'SELECT generation FROM projection_generations WHERE name = $1';
    const result = await db.query<{ generation: string | number }>(sql, [budgets.name]);
    const generation = expect(Number(result.rows[0]?.generation));
    generation.toBe(1);
  }

  async function runWorker()
  {
    const args = ['--experimental-strip-types', 'apps/ops/src/worker.ts', 'budgets'];
    const child = spawn(process.execPath, args, { env, stdio: 'ignore' });
    async function waitForExit(): Promise<void>
    {
      await once(child, 'exit');
    }
    const exited = waitForExit();
    async function caughtUp()
    {
      const exitCode = expect(child.exitCode);
      exitCode.toBeNull();
      const checkpoint = expect(await runner.checkpoint(budgets));
      checkpoint.toBe(await nats.store.head());
    }
    try {
      await vi.waitFor(caughtUp, { timeout: 20_000, interval: 100 });
      // A checkpoint alone cannot tell us whether the paying group was restored.
      const projected = await readBudget(db, 'test');
      const group = expect(totals(projected, recordedAt, sales));
      group.toMatchObject({ todayCents: 9, monthCents: 9, reservedCents: 0 });
      group.toEqual(totals(actor.state, recordedAt, sales));
      const overall = expect(totals(projected, recordedAt));
      overall.toEqual(totals(actor.state, recordedAt));
      await checkGeneration();
    } finally {
      child.kill('SIGTERM');
      await exited;
    }
  }

  const actor = new BudgetActor(nats.store, 'test', clock);
  try {
    const append = await saveBudgetHistory(nats.store);
    await runner.initialise(budgets);
    await runner.run(budgets);
    // Older installations omitted the paying group on the stored model call.
    const legacy = await readBudget(db, 'test');
    for (const reservation of legacy.reservations)
      delete reservation.call.payingGroupId;
    const update = 'UPDATE model_budgets SET state = $1 WHERE silo = $2';
    await db.query(update, [JSON.stringify(legacy), 'test']);
    await actor.start();
    await runWorker();
    await append(BudgetEventType.PeriodStarted, { periodStart: '2026-10-01T00:00:00.000Z' });
    await runWorker();
    const before = await readBudget(db, 'test');
    const args = ['run', 'replay', '--', 'budgets', '--verify'];
    const { stdout } = await exec('npm', args, { env });
    const summary = expect(stdout);
    summary.toContain('rebuilt state matched the live projection');
    const after = expect(await readBudget(db, 'test'));
    after.toEqual(before);
    await checkGeneration();
    const verified = await readBudget(db, 'test');
    const group = expect(totals(verified, recordedAt, sales));
    group.toEqual(totals(actor.state, recordedAt, sales));
  } finally {
    await nats.close();
    await dbs.close();
  }
}

it('upgrades pending and settled legacy budget projections to actor totals and keeps them identical after replay',
  upgradeLegacyBudget, 60_000);

/** Keep the command output in the test without writing it to the terminal. */
function collectOutput()
{
  const lines: string[] = [];
  function record(line: string)
  {
    lines.push(line);
  }

  const output = vi.spyOn(console, 'log');
  output.mockImplementation(record);
  return { lines, output };
}

/** Check both the command summary and the broker's refusal to accept writes. */
async function checkProjectionPermissions()
{
  const nats = await natsFixture();
  const { output } = collectOutput();
  try {
    const change = { event: event('dry-run'), expectedSequence: 0 };
    const appended = await nats.store.append(change);
    const status = expect(appended.status);
    status.toBe('appended');
    await replay(['members', '--dry-run'], nats.env('projection'));
    const summary = expect(output);
    summary.toHaveBeenCalledWith('DRY RUN: members can replay 1 events; nothing changed.');

    const connection = await nats.client('projection');
    const statuses = connection.status();
    async function waitForRefusal()
    {
      for await (const status of statuses) {
        if (status.type === connectionError)
          return status.error;
      }
      throw new Error('Connection ended without a permission refusal');
    }

    const refusal = waitForRefusal();
    connection.publish('ev.member.attack', '{}');
    const failure = expect(await refusal);
    failure.toMatchObject({ operation: publishAttempt, subject: 'ev.member.attack' });
  } finally {
    output.mockRestore();
    await nats.close();
  }
}

/** Refuse a rebuild while another process could still be using the active store. */
async function requireStopConfirmation()
{
  const nats = await natsFixture();
  try {
    const attempt = replay(['openfga'], nats.env('projection'));
    const failure = expect(attempt);
    await failure.rejects.toThrow('stop decisions');
  } finally {
    await nats.close();
  }
}

/** Seed both a server and a tool policy before testing the catalogue rebuild. */
async function registerTool(store: EventStore)
{
  const registered = event('registered', 'mcp-odoo', 'mcp.server_registered');
  const serverData = { ...registered.data, serverId: 'odoo' };
  Reflect.deleteProperty(serverData, 'memberId');
  const serverEvent = { ...registered, data: serverData };
  const server = await store.append({ event: serverEvent, expectedSequence: 0 });
  const serverStatus = expect(server.status);
  serverStatus.toBe('appended');

  const mode = event('mode', 'mcp-odoo', 'mcp.tool_mode_set');
  const modeData = { ...mode.data, serverId: 'odoo', toolName: 'read', mode: allowed };
  Reflect.deleteProperty(modeData, 'memberId');
  const modeEvent = { ...mode, data: modeData };
  const policy = await store.append({ event: modeEvent, expectedSequence: 1 });
  const toolStatus = expect(policy.status);
  toolStatus.toBe('appended');
}

/** Check that only a repair makes readers reload the projected catalogue. */
async function rebuildCatalogue()
{
  const dbs = await databases();
  const nats = await natsFixture();
  const db = pgDb(dbs.queue);
  const silent = 'silent';
  const logger = createLogger('mcp-replay-test', { level: silent });
  const runner = new ProjectionRunner(db, nats.reader, logger);
  const env = {
    ...process.env, ...nats.env('projection'),
    DATABASE_URL: String(dbs.queue.options.connectionString), LOG_LEVEL: silent,
  };

  async function checkGeneration(expected: number)
  {
    const sql = 'SELECT generation FROM projection_generations WHERE name = $1';
    const result = await db.query<{ generation: string | number }>(sql, [mcpCatalogue.name]);
    const generation = expect(Number(result.rows[0]?.generation));
    generation.toBe(expected);
  }

  try {
    await registerTool(nats.store);
    await runner.initialise(mcpCatalogue);
    await runner.run(mcpCatalogue);

    const args = ['run', 'replay', '--', 'mcp-catalogue'];
    const verify = [...args, '--verify'];
    const { stdout } = await exec('npm', verify, { env });
    const summary = expect(stdout);
    summary.toContain(
      'PASS: mcp-catalogue switched atomically at event 2; rebuilt state matched the live projection.',
    );
    const servers = await db.query<{ server_id: string }>('SELECT server_id FROM mcp_catalogue');
    const entries = expect(servers.rows);
    entries.toEqual([{ server_id: 'odoo' }]);
    const selectTools = 'SELECT tool_name, mode FROM mcp_tool_modes';
    const tools = await db.query<{ tool_name: string; mode: string }>(selectTools);
    const policy = expect(tools.rows);
    policy.toEqual([{ tool_name: 'read', mode: allowed }]);
    const checkpoint = expect(await runner.checkpoint(mcpCatalogue));
    checkpoint.toBe(2);
    await checkGeneration(0);

    await db.query("UPDATE mcp_tool_modes SET mode = 'block'");
    await exec('npm', args, { env });
    const modes = await db.query<{ mode: string }>('SELECT mode FROM mcp_tool_modes');
    const repaired = expect(modes.rows);
    repaired.toEqual([{ mode: allowed }]);
    await checkGeneration(1);
  } finally {
    await nats.close();
    await dbs.close();
  }
}

/** Verify that the operator can remove a stale store while the active one stays protected. */
async function checkStoreCommands(apiUrl: string, staleId: string, activeId: string)
{
  const env = { OPENFGA_API_URL: apiUrl, OPENFGA_STORE_ID: activeId, SILO_ID: 'test' };
  function listsStaleStore(line: string)
  {
    return line.startsWith(`${staleId}\t`) && line.endsWith('\tno');
  }

  function listsActiveStore(line: string)
  {
    return line.startsWith(`${activeId}\t`) && line.endsWith('\tyes');
  }

  const { lines, output } = collectOutput();
  try {
    await replay(['openfga', '--list-stores'], env);
    const listing = expect(lines);
    listing.toContain('ID\tNAME\tCREATED\tACTIVE');
    const stale = expect(lines.some(listsStaleStore));
    stale.toBe(true);
    const active = expect(lines.some(listsActiveStore));
    active.toBe(true);
    const deletion = expect(replay(['openfga', '--delete-store', activeId], env));
    await deletion.rejects.toThrow('active OpenFGA store');
    await replay(['openfga', '--delete-store', staleId], env);
  } finally {
    output.mockRestore();
  }
}

/** Interrupt a third rebuild and verify the first two stores survive it. */
async function retainCompletedStores()
{
  const dbs = await databases();
  const fga = await openfga(await dbs.postgres());
  const nats = await natsFixture();
  const prefix = 'members-test-rebuild-';

  async function storeIds()
  {
    const stores = await listRebuildStores(fga.apiUrl, prefix);
    function storeId(store: typeof stores[number])
    {
      return store.id;
    }
    const ids = stores.map(storeId);
    return ids.sort();
  }

  function head()
  {
    return Promise.resolve(2);
  }

  async function* subscribe(fromSequence: number, signal?: AbortSignal)
  {
    for await (const stored of nats.reader.subscribe(fromSequence, signal)) {
      yield stored;
      throw new Error('injected rebuild failure');
    }
  }

  try {
    const joined = { event: event('joined'), expectedSequence: 0 };
    const saved = await nats.store.append(joined);
    const status = expect(saved.status);
    status.toBe('appended');
    const first = await rebuildMembers(fga.apiUrl, 'test', nats.reader);
    const second = await rebuildMembers(fga.apiUrl, 'test', nats.reader);
    const failingSource = { head, subscribe };
    const attempt = expect(rebuildMembers(fga.apiUrl, 'test', failingSource));
    await attempt.rejects.toThrow('injected rebuild failure');
    const retained = expect(await storeIds());
    const completed = [first.binding.storeId, second.binding.storeId];
    retained.toEqual(completed.sort());

    await checkStoreCommands(fga.apiUrl, first.binding.storeId, second.binding.storeId);
    const remaining = expect(await storeIds());
    remaining.toEqual([second.binding.storeId]);
  } finally {
    for (const store of await listRebuildStores(fga.apiUrl, prefix))
      await deleteStoreById(fga.apiUrl, store.id);
    await nats.close();
    await fga.close();
    await dbs.close();
  }
}

const withPostgres = it.skipIf(!process.env['PG_TEST_URL']);
it('replays with projection credentials and cannot publish events', checkProjectionPermissions);
it('refuses an online OpenFGA rebuild without the stop confirmation', requireStopConfirmation);
withPostgres(
  'runs the MCP catalogue replay command with projection credentials and PostgreSQL',
  rebuildCatalogue,
  30_000,
);
it(
  'retains completed OpenFGA rebuilds and lets the operator remove only a stale store',
  retainCompletedStores,
  45_000,
);
