import { afterEach, expect, it, vi } from 'vitest';
import { pilotProjectionNames } from './pilot-projections.ts';
import { waitForPackageCatchUp } from './scheduled-backup-checkpoints.ts';

const state = vi.hoisted(function checkpointState() {
  return { behind: '', reads: 0, closes: 0, stopped: false };
});

vi.mock('@opencrane/event-store/nats-connection', function eventBoundary() {
  async function connectNats() {
    function json() {
      return {
        created: '2026-12-01T00:00:00Z',
        config: { name: 'EVENTS', subjects: ['events.>'], storage: 'file',
          retention: 'limits', num_replicas: 1, discard: 'old' },
        state: { first_seq: 1, last_seq: 7, messages: 7 },
      };
    }
    async function request() {
      return { json };
    }
    async function close() {
      state.stopped = true;
    }
    return { request, close };
  }
  return { connectNats };
});

vi.mock('pg', function databaseBoundary() {
  class Client {
    async connect() {}
    query(sql: string) {
      if (sql.includes('handler_dispatcher')) {
        const sequence = state.behind === 'dispatcher' ? '6' : '7';
        const result = { rows: [{ sequence }] };
        return Promise.resolve(result);
      }
      state.reads++;
      const names = [...pilotProjectionNames(true), 'memory'];
      const rows = [];
      for (const name of names) {
        const sequence = state.behind === name ? '6' : '7';
        const row = { name, sequence };
        rows.push(row);
      }
      const result = { rows };
      return Promise.resolve(result);
    }
    async end() {
      state.closes++;
    }
  }
  return { Client };
});

function reset() {
  vi.useRealTimers();
  state.behind = '';
  state.reads = 0;
  state.closes = 0;
  state.stopped = false;
}
afterEach(reset);

async function acceptsCurrentReaders() {
  await waitForPackageCatchUp();
  expect(state.reads).toBe(1);
  expect(state.closes).toBe(2);
  expect(state.stopped).toBe(true);
}
it('waits for every installed projection and the dispatcher', acceptsCurrentReaders);

for (const name of ['members', 'memory', 'dispatcher', 'routines']) {
  async function waitsForReader() {
    vi.useFakeTimers();
    state.behind = name;
    const waiting = waitForPackageCatchUp();
    await vi.advanceTimersByTimeAsync(1000);
    expect(state.stopped).toBe(false);
    state.behind = '';
    await vi.advanceTimersByTimeAsync(500);
    await waiting;
    expect(state.stopped).toBe(true);
  }
  it(`does not report ready while ${name} is behind`, waitsForReader);
}

async function refusesStalledReader() {
  vi.useFakeTimers();
  state.behind = 'dispatcher';
  const waiting = waitForPackageCatchUp();
  const refusal = expect(waiting).rejects.toThrow('dispatcher');
  await vi.advanceTimersByTimeAsync(120_000);
  await refusal;
  expect(state.stopped).toBe(true);
  expect(state.closes).toBe(state.reads * 2);
}
it('names a stalled reader and closes its connections', refusesStalledReader);
