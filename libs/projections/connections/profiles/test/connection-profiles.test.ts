/** @file Rebuild the connection list without copying account settings or credential references. */
import assert from 'node:assert/strict';

import { PGlite } from '@electric-sql/pglite';
import { it } from 'vitest';

import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { pgliteDb } from '@opencrane/projections-database/pglite';

import { connectionProfiles } from '../src/connection-profiles.ts';

const testSilo = 'test';
const anotherSilo = 'another';
const member = 'alice';
const server = 'mail';
const profile = 'work';
const personal = 'personal';
const bearerCreation = 'bearer_create';
const reference = 'secret:fixture-only';
const accountCreated = 'connection.created';
const origin = 'opencrane-server';
const humanMember = 'human';
const anotherEvent = 'connection.revoked';
const firstPosition = 7;
const wrongStream = 'connection-bob-mail-work';

function creation(): EventEnvelope
{
  const activation = {
    connectionId: 'installed', ownerKind: personal, purpose: personal, generation: 1,
    uid: 'fixture', resourceVersion: 'fixture', endpointDigest: 'a'.repeat(64),
    operationId: 'create-work', changedBy: member, expectedSequence: 0,
    appendUntil: 1_800_000_000_000, reason: bearerCreation,
  };
  const data = {
    userId: member, serverId: server, profile, secretRef: reference, activation,
  };
  return {
    id: activation.operationId, commandId: 'save-profile', source: origin,
    principal: { kind: humanMember, id: member }, time: '2026-10-10T00:00:00Z',
    silo: testSilo, subject: 'connection-alice-mail-work', type: accountCreated,
    correlation: {}, data,
  };
}

type IndexedProfile = {
  silo: string;
  member_id: string;
  server_id: string;
  profile_id: string;
  position: number;
};

async function rebuildProfileIndex()
{
  const engine = await PGlite.create();
  const db = pgliteDb(engine);
  const event = creation();
  const differentMember = { ...event, subject: wrongStream };
  const unrelated = { ...event, type: anotherEvent };
  const legacyData = { userId: member, serverId: server, profile, secretRef: reference };
  const noActivation = { ...event, data: legacyData };
  const second = { ...event, silo: anotherSilo };
  const saved = {
    silo: testSilo, member_id: member, server_id: server,
    profile_id: profile, position: firstPosition,
  };
  const other = { ...saved, silo: anotherSilo, position: firstPosition + 2 };
  const list = 'SELECT * FROM connection_profiles ORDER BY position';
  try
  {
    assert.equal(connectionProfiles.name, 'connection-profiles');
    await connectionProfiles.create(db);
    await connectionProfiles.apply(db, differentMember, 1);
    await connectionProfiles.apply(db, unrelated, 2);
    await connectionProfiles.apply(db, noActivation, 3);
    const before = await db.query<IndexedProfile>(list);
    assert.deepEqual(before.rows, []);
    await connectionProfiles.apply(db, event, firstPosition);
    await connectionProfiles.apply(db, event, firstPosition + 1);
    await connectionProfiles.apply(db, second, other.position);
    const after = await db.query<IndexedProfile>(list);
    assert.deepEqual(after.rows, [saved, other]);
    await connectionProfiles.drop(db);
    await connectionProfiles.create(db);
    const reset = await db.query<IndexedProfile>(list);
    assert.deepEqual(reset.rows, []);
    await connectionProfiles.apply(db, event, firstPosition);
    await connectionProfiles.apply(db, second, other.position);
    const replay = await db.query<IndexedProfile>(list);
    assert.deepEqual(replay.rows, after.rows);
  }
  finally
  {
    await engine.close();
  }
}

it('indexes personal activations once per silo and keeps the first position', rebuildProfileIndex);
