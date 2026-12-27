/** @file Check what members and administrators can read after the worker replays add-on requests. */
import assert from 'node:assert/strict';

import { afterAll, beforeAll, it } from 'vitest';

import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { addonRequestedDataSchema } from '@opencrane/events-tools-requests';

import { addonRequests, readAddonRequests } from '../src/addon-requests.ts';
import { members } from '@opencrane/projections-people-members';
import { database } from '@opencrane/projections-database/testing';

type SubmittedRequest = ReturnType<typeof addonRequestedDataSchema.parse>;

// Keep these event examples independent of the names used in the worker.
const Saved = {
  Requested: 'addon.requested',
  Decided: 'addon.decided',
  MemberJoined: 'member.joined',
  Member: 'member',
  Added: 'added',
  Server: 'opencrane-server',
  Human: 'human',
} as const;

const testSilo = 'orchard';
const secondSilo = 'farm';
const alice = 'alice';
const bob = 'bob';
const administrator = 'admin';
const firstTime = '2026-11-01T12:00:00Z';
const laterTime = '2026-11-01T12:00:01Z';
const formerMember = 'Former member';
const joined: EventEnvelope = {
  id: 'joined', commandId: 'accept', source: Saved.Server, subject: `member-${alice}`,
  type: Saved.MemberJoined, time: firstTime, silo: testSilo, correlation: {},
  principal: { kind: Saved.Human, id: alice },
  data: {
    memberId: alice, email: 'alice@example.org', role: Saved.Member, displayName: 'Alice',
  },
};
const calendar = {
  requestId: '00000000-0000-4000-8000-000000000001', name: 'Calendar',
  purpose: 'Schedule a visit', requestedBy: alice,
};
const mail = {
  requestId: '00000000-0000-4000-8000-000000000002', name: 'Mail',
  purpose: 'Confirm the dates', requestedBy: bob,
};
const travel = {
  requestId: '00000000-0000-4000-8000-000000000003', name: 'Maps',
  purpose: 'Plan the route', requestedBy: alice,
};
const answer = { outcome: Saved.Added, serverId: 'office' };

let storage: Awaited<ReturnType<typeof database>>;

function request(details: SubmittedRequest, time: string, silo = testSilo): EventEnvelope
{
  const id = details.requestId;
  return {
    id, commandId: id, source: Saved.Server, subject: `addon-${id}`, silo, time,
    type: Saved.Requested, correlation: {}, principal: { kind: Saved.Human, id: details.requestedBy },
    data: details,
  };
}

async function replay()
{
  storage = await database('pg');
  const db = storage.db;
  await members.create(db);
  await addonRequests.create(db);
  await members.apply(db, joined, 1);
  await addonRequests.apply(db, request(mail, firstTime), 2);
  await addonRequests.apply(db, request(calendar, firstTime), 3);
  await addonRequests.apply(db, request(travel, laterTime), 4);
  await addonRequests.apply(db, request(calendar, firstTime, secondSilo), 5);
  const requestId = calendar.requestId;
  const decision: EventEnvelope = {
    id: 'decision', commandId: `${requestId}-decision`, source: Saved.Server,
    subject: `addon-${requestId}`, time: laterTime, silo: testSilo, correlation: {},
    type: Saved.Decided, principal: { kind: Saved.Human, id: administrator },
    data: { requestId, decidedBy: administrator, ...answer },
  };
  await addonRequests.apply(db, decision, 6);
  await addonRequests.apply(db, request(calendar, firstTime), 3);
}

async function close()
{
  await storage.close();
}

beforeAll(replay);
afterAll(close);

const calendarRow = { ...calendar, requesterName: 'Alice', requestedAt: firstTime, decision: answer };
const mailRow = { ...mail, requesterName: formerMember, requestedAt: firstTime, decision: null };
const travelRow = { ...travel, requesterName: 'Alice', requestedAt: laterTime, decision: null };

async function listQueue()
{
  const queue = await readAddonRequests(storage.db, testSilo);
  assert.deepEqual(queue, [travelRow, calendarRow, mailRow]);
}

async function listPersonal()
{
  const own = await readAddonRequests(storage.db, testSilo, alice);
  assert.deepEqual(own, [travelRow, calendarRow]);
}

async function listSecondSilo()
{
  const queue = await readAddonRequests(storage.db, secondSilo);
  const open = { ...calendar, requesterName: formerMember, requestedAt: firstTime, decision: null };
  assert.deepEqual(queue, [open]);
}

async function refuseInvalidDecision()
{
  const requestId = travel.requestId;
  const incomplete: EventEnvelope = {
    id: 'missing-server', commandId: `${requestId}-decision`, source: Saved.Server,
    subject: `addon-${requestId}`, time: laterTime, silo: testSilo, correlation: {},
    type: Saved.Decided, principal: { kind: Saved.Human, id: administrator },
    data: { requestId, decidedBy: administrator, outcome: Saved.Added },
  };
  const result = addonRequests.apply(storage.db, incomplete, 7);
  const invalidRecord = { name: 'ZodError' };
  await assert.rejects(result, invalidRecord);
  await listPersonal();
}

it('refuses an incomplete addition and leaves the request open', refuseInvalidDecision);
it('orders by newest request then ID and retains the decision on replay', listQueue);
it('shows a member only their requests and omits the decision maker', listPersonal);
it('keeps names and decisions private when IDs match in two silos', listSecondSilo);
