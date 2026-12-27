import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { TimeoutError } from '@nats-io/transport-node';
import { event } from '@opencrane/nats-broker-fixture';
import { createLogger } from '@opencrane/observability';
import { members } from '@opencrane/projections-people-members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { EventSource } from '@opencrane/projections/models/event-source';
import type { Projection } from '@opencrane/projections/models/projection';
import { database } from '@opencrane/projections-database/testing';
import { createLiveProjectionRunner } from '../../src/projector/projection-reader.ts';

const invite: StoredEvent = {
  sequence: 1, event: event('invite', 'member-alice', 'member.invited'),
};
const join: StoredEvent = { sequence: 2, event: event('join') };
const remove: StoredEvent = {
  sequence: 3, event: event('remove', 'member-alice', 'member.removed'),
};
const inviteBob: StoredEvent = {
  sequence: 4, event: event('invite-bob', 'member-bob', 'member.invited'),
};

const logger = createLogger('projection-interruption', { level: 'silent' });
let storage: Awaited<ReturnType<typeof database>>;
let runner: ProjectionRunner;
let stop: AbortController;
let runLive: (projection: Projection) => Promise<void>;
let events: StoredEvent[];

function readHead() {
  return Promise.resolve(events.length);
}

async function* subscribeFrom(fromSequence: number) {
  const remaining = events.slice(fromSequence - 1);
  await Promise.resolve();
  yield* remaining;
}

const head = vi.fn<EventSource['head']>(readHead);
const subscribe = vi.fn<EventSource['subscribe']>(subscribeFrom);
const source: EventSource = { head, subscribe };

async function memberRows() {
  const result = await storage.db.query('SELECT member_id, status FROM members ORDER BY member_id');
  return result.rows;
}

async function memberChanges() {
  const result = await storage.db.query(
    "SELECT position::integer, member ->> 'status' AS status FROM member_changes ORDER BY position",
  );
  return result.rows;
}

async function initialiseProjection() {
  head.mockReset();
  subscribe.mockReset();
  events = [];
  storage = await database('pglite');
  runner = new ProjectionRunner(storage.db, source, logger);
  stop = new AbortController();
  runLive = createLiveProjectionRunner(storage.db, source, logger, stop.signal);
  await runner.initialise(members);
}

async function closeProjection() {
  stop.abort();
  await storage.close();
}

beforeEach(initialiseProjection);
afterEach(closeProjection);

it('survives an interrupted head read while idle and applies the next event', async () => {
  events.push(invite);
  await runLive(members);
  await runLive(members);

  head.mockRejectedValueOnce(new TimeoutError());
  await runLive(members);
  expect(await runner.checkpoint(members)).toBe(1);
  expect(await memberRows()).toEqual([{ member_id: 'alice', status: 'invited' }]);

  events.push(join);
  await runLive(members);
  expect(await runner.checkpoint(members)).toBe(2);
  expect(await memberRows()).toEqual([{ member_id: 'alice', status: 'joined' }]);
  expect(await memberChanges()).toEqual([
    { position: 1, status: 'invited' },
    { position: 2, status: 'joined' },
  ]);
});

it('resumes after a delivery interruption with the same history as a clean replay', async () => {
  events.push(invite, join, remove);
  async function* interruptedRead(fromSequence: number) {
    expect(fromSequence).toBe(1);
    yield invite;
    expect(await runner.checkpoint(members)).toBe(1);
    expect(await memberRows()).toEqual([{ member_id: 'alice', status: 'invited' }]);
    throw new TimeoutError();
  }
  subscribe.mockImplementationOnce(interruptedRead);

  await runLive(members);
  expect(await runner.checkpoint(members)).toBe(3);
  expect(await memberRows()).toEqual([{ member_id: 'alice', status: 'removed' }]);

  events.push(inviteBob);
  await runLive(members);
  const rows = [
    { member_id: 'alice', status: 'removed' },
    { member_id: 'bob', status: 'invited' },
  ];
  const changes = [
    { position: 1, status: 'invited' },
    { position: 2, status: 'joined' },
    { position: 3, status: 'removed' },
    { position: 4, status: 'invited' },
  ];
  expect(await runner.checkpoint(members)).toBe(4);
  expect(await memberRows()).toEqual(rows);
  expect(await memberChanges()).toEqual(changes);

  await runner.rebuild(members);
  expect(await runner.checkpoint(members)).toBe(4);
  expect(await memberRows()).toEqual(rows);
  expect(await memberChanges()).toEqual(changes);
});

it('rolls back and propagates a matching timeout thrown by the projection', async () => {
  events.push(invite);
  await runLive(members);
  events.push(join);
  const error = new TimeoutError();
  const applyMembers = members.apply.bind(members);
  const apply = vi.fn<Projection['apply']>(applyMembers);
  const interruptedApply: Projection['apply'] = async function (transaction, envelope, position) {
    await members.apply(transaction, envelope, position);
    throw error;
  };
  apply.mockImplementationOnce(interruptedApply);
  const projection = { ...members, apply };

  await expect(runLive(projection)).rejects.toBe(error);
  expect(apply).toHaveBeenCalledTimes(1);
  expect(await runner.checkpoint(members)).toBe(1);
  expect(await memberRows()).toEqual([{ member_id: 'alice', status: 'invited' }]);
  expect(await memberChanges()).toEqual([{ position: 1, status: 'invited' }]);
});
