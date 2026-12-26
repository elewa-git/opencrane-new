import { expect, it, onTestFinished, vi } from 'vitest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/event-store/testing';
import { requireOnlyAdmissions, requireTrackedPosition } from '../src/checks/mcp-position.ts';

const silo = 'test';
const server = 'calendar';
const subject = 'mcp-' + server;
const admission = 'mcp.dispatch_admitted';
const policy = 'mcp.tool_mode_set';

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
  async function* changes()
  {
    for (const row of rows)
      yield await Promise.resolve(row);
  }
  const store = nats.store;
  const latest = vi.spyOn(store, 'head').mockResolvedValue(12);
  const reads = vi.spyOn(store, 'readStream').mockImplementation(changes);
  const deadline = store.clock.now() + 2_000;
  return { store, latest, reads, rows, deadline };
}

/** Other admissions may advance a catalogue. A later policy change is outside this check. */
async function permitsOnlyOtherAdmissions()
{
  const { store, latest, reads, rows, deadline } = await positions();
  rows.push(saved(8, admission), saved(12, admission), saved(13, policy));
  await requireTrackedPosition(store, silo, subject, 6, server, deadline);
  expect(latest).toHaveBeenCalledExactlyOnceWith(subject, deadline);
  expect(reads).toHaveBeenCalledExactlyOnceWith(subject, 7, deadline);
}

/** Reject an incomplete interval, a different installation and a changed policy independently. */
async function refusesUnverifiedPositions()
{
  const { store, rows, deadline } = await positions();
  function confirm()
  {
    return requireOnlyAdmissions(store, silo, subject, 6, 12, deadline);
  }
  rows.push(saved(8, admission));
  await expect(confirm()).rejects.toThrow('MCP position unavailable');
  rows.push(saved(12, admission, 'other'));
  await expect(confirm()).rejects.toThrow('MCP policy changed');
  rows.pop();
  rows.push(saved(12, policy));
  await expect(confirm()).rejects.toThrow('MCP policy changed');
}

/** Exact positions on other streams cannot borrow the exception for another admission. */
async function checksExactPositions()
{
  const { store, reads, deadline } = await positions();
  await requireOnlyAdmissions(store, silo, subject, 12, 12, deadline);
  const earlier = requireOnlyAdmissions(store, silo, subject, 12, 11, deadline);
  await expect(earlier).rejects.toThrow('MCP policy changed');
  await requireTrackedPosition(store, silo, 'member-alice', 12, server, deadline);
  const changed = requireTrackedPosition(store, silo, 'member-alice', 6, server, deadline);
  await expect(changed).rejects.toThrow('MCP position changed');
  const other = requireTrackedPosition(store, silo, subject, 6, 'mail', deadline);
  await expect(other).rejects.toThrow('MCP position changed');
  expect(reads).not.toHaveBeenCalled();
}

it('checks the original deadline and only the changes in range', permitsOnlyOtherAdmissions);
it('rejects incomplete history or a different policy', refusesUnverifiedPositions);
it('requires other streams to match exactly without reading their history', checksExactPositions);
