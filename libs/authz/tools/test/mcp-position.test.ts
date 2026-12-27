/** @file Check the interval during which a tool approval must still apply. */
import assert from 'node:assert/strict';

import { it, onTestFinished, vi } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/event-store/testing';

import {
  requireOnlyAdmissions, requireTrackedPosition, requireTrackedPositions,
} from '../src/mcp-position.ts';

const silo = 'test';
const server = 'calendar';
const subject = 'mcp-' + server;
const admission = 'mcp.dispatch_admitted';
const policy = 'mcp.tool_mode_set';
const approval = { silo, subject, position: 6 };
const latestApproval = { silo, subject, position: 12 };

/** Reproduce a stream entry at its position in the installation's log. */
function saved(sequence: number, type: string, installation = silo): StoredEvent
{
  const event = {
    id: 'event-' + sequence, type, silo: installation, data: {}, subject, source: 'models',
    time: '2026-10-09T00:00:00Z', correlation: {},
  };
  return { sequence, event };
}

/** Record each read so a retry cannot silently replay history or extend its deadline. */
async function positions()
{
  const nats = await natsFixture();
  onTestFinished(nats.close.bind(nats));
  const rows: StoredEvent[] = [];
  /** Return only the changes arranged for this case. */
  async function* changes()
  {
    for (const row of rows)
      yield await Promise.resolve(row);
  }
  const store = nats.store;
  const latest = vi.spyOn(store, 'head');
  latest.mockResolvedValue(12);
  const reads = vi.spyOn(store, 'readStream');
  reads.mockImplementation(changes);
  const deadline = store.clock.now() + 2_000;
  return { store, latest, reads, rows, deadline };
}

/** Other admissions may advance a catalogue. A later policy change is outside this check. */
async function permitsOnlyOtherAdmissions()
{
  const { store, latest, reads, rows, deadline } = await positions();
  const first = saved(8, admission);
  const second = saved(12, admission);
  const later = saved(13, policy);
  rows.push(first, second, later);
  await requireTrackedPosition(store, approval, server, deadline);
  assert.deepEqual(latest.mock.calls, [[subject, deadline]]);
  assert.deepEqual(reads.mock.calls, [[subject, 7, deadline]]);
}

/** Reject an incomplete interval, a different installation and a changed policy independently. */
async function refusesUnverifiedPositions()
{
  const { store, rows, deadline } = await positions();
  /** Check the same interval when the next record changes. */
  function confirm()
  {
    return requireOnlyAdmissions(store, approval, 12, deadline);
  }
  const initial = saved(8, admission);
  rows.push(initial);
  await assert.rejects(confirm, { message: 'MCP position unavailable' });
  const foreign = saved(12, admission, 'other');
  rows.push(foreign);
  await assert.rejects(confirm, { message: 'MCP policy changed' });
  rows.pop();
  const changed = saved(12, policy);
  rows.push(changed);
  await assert.rejects(confirm, { message: 'MCP policy changed' });
}

/** Exact positions on other streams cannot borrow the exception for another admission. */
async function checksExactPositions()
{
  const { store, reads, deadline } = await positions();
  await requireOnlyAdmissions(store, latestApproval, 12, deadline);
  const earlier = requireOnlyAdmissions(store, latestApproval, 11, deadline);
  await assert.rejects(earlier, { message: 'MCP policy changed' });
  const currentMember = { silo, subject: 'member-alice', position: 12 };
  const previousMember = { silo, subject: 'member-alice', position: 6 };
  await requireTrackedPosition(store, currentMember, server, deadline);
  const changed = requireTrackedPosition(store, previousMember, server, deadline);
  await assert.rejects(changed, { message: 'MCP position changed' });
  const other = requireTrackedPosition(store, approval, 'mail', deadline);
  await assert.rejects(other, { message: 'MCP position changed' });
  assert.strictEqual(reads.mock.calls.length, 0);
}

it('checks the original deadline and only the changes in range', permitsOnlyOtherAdmissions);
it('rejects incomplete history or a different policy', refusesUnverifiedPositions);
it('requires other streams to match exactly without reading their history', checksExactPositions);

/** Stop before the next credential read if a grant changed behind a concurrent tool call. */
async function refusesAfterAdmission()
{
  const { store, rows, latest, reads, deadline } = await positions();
  const accepted = saved(12, admission);
  rows.push(accepted);
  const grant = 'member-alice';
  const pending = new Map<string, number>();
  pending.set(subject, 6);
  pending.set(grant, 5);
  pending.set('credential-pending', 12);
  const check = requireTrackedPositions(store, silo, pending, server, deadline);
  await assert.rejects(check, { message: 'MCP position changed' });
  assert.deepEqual(latest.mock.calls, [[subject, deadline], [grant, deadline]]);
  assert.deepEqual(reads.mock.calls, [[subject, 7, deadline]]);
}

it('stops on a changed grant after a valid concurrent admission', refusesAfterAdmission);
