/** @file Recover saved connection changes without returning or resending credentials. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { ProfileControl } from '@opencrane/events-connections/profiles';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { pgDb } from '@opencrane/projections/postgres';
import type { Db } from '@opencrane/projections/db';
import {
  changePersonalConnection, saveBearerConnection,
} from '@opencrane/models/bearer-connections';

import { waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import { ActorId, MessageField } from '../../conversations/examples.ts';
import { AccountCommand, keySaveWindowMs } from '../account-examples.ts';
import { ConnectionExample, changeReply, refusalReply } from '../access/profile-responses.ts';
import {
  unverifiedIdentity, ProfileEvent, BadRecord, installedConnection, closedAfterDeadline,
  revokedChange, startupMs, administratorId,
} from '../../support/connections/profiles/receipt-examples.ts';
import {
  privateCanary, material, nats, storage, app, binding, initialise, close, headers, savedProfile,
  restart, restartWithNewConnection, get, readSubject, receiptUrl, stage, outcomes, checkAccess,
} from '../../support/connections/profiles/receipt-server.ts';

beforeAll(initialise, startupMs);
afterAll(close);

/** Describe the recorded result using the original event and its saved position. */
function expectedReceipt(
  row: StoredEvent,
  action: typeof AccountCommand.Create | typeof laterChanges[number] = AccountCommand.Create,
  generation: number | null = 1,
)
{
  return { status: ConnectionExample.Confirmed, changeRef: row.event.commandId,
    eventId: row.event.id, eventType: row.event.type, recordedAt: row.event.time,
    sequence: row.sequence, action, generation, identityStatus: unverifiedIdentity };
}

const laterChanges = [AccountCommand.Rotate, ConnectionExample.Revoke] as const;

/** Record a rotation whose acknowledgement is lost, then save a later profile change. */
async function loseRotationReply(later: typeof laterChanges[number])
{
  const fixture = await savedProfile();
  const input: Parameters<typeof saveBearerConnection>[4] = { action: AccountCommand.Rotate,
    serverId: fixture.serverId, connectionId: installedConnection,
    profileId: fixture.profileId, changeRef: 'lost', expectedSequence: fixture.revision,
    expectedGeneration: 1, appendUntil: Date.now() + keySaveWindowMs };
  const stageCredential = vi.fn(stage);
  const custody = { stage: stageCredential };
  const database = pgDb(storage.queue);

  /** Hold the profile lock so contention cannot replace the lost reply under test. */
  function waitForLock<Result>(name: string, work: (db: Db) => Promise<Result>)
  {
    assert.ok(typeof database.lock === 'function');
    return database.lock(name, work);
  }
  const coordination = { lock: waitForLock };

  /** Rotate the key under the same lock used by the profile handler. */
  async function save()
  {
    return saveBearerConnection(nats.store, binding, ActorId.Alice, custody, input,
      material, coordination);
  }
  const append = nats.store.append.bind(nats.store);

  /** Discard the acknowledgement after the command has been recorded. */
  async function loseReply(command: Parameters<typeof append>[0]): Promise<never>
  {
    await append(command);
    throw new Error('Lost reply');
  }
  const loseReplySpy = vi.spyOn(nats.store, 'append');
  loseReplySpy.mockImplementationOnce(loseReply);
  const interrupted = expect(save());
  await interrupted.rejects.toThrow('Lost reply');
  vi.restoreAllMocks();
  const rows = await history(nats.store, fixture.subject, 'test');
  const stringifyCheck = expect(JSON.stringify(rows));
  stringifyCheck.not.toContain(material);
  const original = rows[1];
  assert.ok(original);
  if (later === AccountCommand.Rotate) {
    input.changeRef = 'later';
    input.expectedSequence = original.sequence;
    input.expectedGeneration = 2;
    await save();
  } else {
    const revoke: Parameters<typeof changePersonalConnection>[3] = { action: ProfileControl.Revoke,
      userId: ActorId.Alice, serverId: fixture.serverId,
      profileId: fixture.profileId, changeRef: 'later', expectedSequence: original.sequence };
    await changePersonalConnection(nats.store, binding, ActorId.Alice, revoke);
  }
  return { fixture, custody, original };
}

/** Recover a lost reply even after another change and the duplicate window have passed. */
async function recoverOriginal(later: typeof laterChanges[number])
{
  const { fixture, custody, original } = await loseRotationReply(later);
  await waitForDuplicateWindow(nats);
  const store = await restartWithNewConnection();
  const noAppend = vi.spyOn(store, 'append');
  const noHead = vi.spyOn(store, 'head');
  const reads = vi.spyOn(store, 'readStream');
  custody.stage.mockClear();
  try {
    const response = await get(receiptUrl(fixture, 'lost'));
    assert.equal(response.statusCode, 200);
    const jsonCheck = expect(changeReply(response));
    jsonCheck.toEqual(expectedReceipt(original, AccountCommand.Rotate, 2));
    const latest = await history(nats.store, fixture.subject, 'test');
    const last = latest.at(-1);
    assert.ok(last);
    const latestResponse = await get(receiptUrl(fixture, 'later'));
    const jsonCheckAgain = expect(changeReply(latestResponse));
    jsonCheckAgain.toEqual(expectedReceipt(last, later,
      later === AccountCommand.Rotate ? 3 : null));
    const noAppendCheck = expect(noAppend);
    noAppendCheck.not.toHaveBeenCalled();
    const noHeadCheck = expect(noHead);
    noHeadCheck.not.toHaveBeenCalled();
    const stageCheck = expect(custody.stage);
    stageCheck.not.toHaveBeenCalled();
    const streams = reads.mock.calls.map(readSubject);
    const mapCheck = expect(streams);
    mapCheck.toEqual([
      fixture.subject, ConnectionExample.MemberStream, ConnectionExample.OwnershipStream,
      fixture.subject, ConnectionExample.MemberStream, ConnectionExample.OwnershipStream,
    ]);
  } finally {
    vi.restoreAllMocks();
    await restart();
  }
}
it.each(laterChanges)(
  'recovers the original lost save after %s, reader restart and deduplication expiry', recoverOriginal);

const extraQueryKey = 'extra';

/** Keep receipts private and refuse requests that try to override the signed member. */
async function isolation()
{
  const fixture = await savedProfile();
  const response = await get(receiptUrl(fixture));
  const rows = await history(nats.store, fixture.subject, 'test');
  const jsonCheck = expect(changeReply(response));
  const [original] = rows;
  assert.ok(original);
  jsonCheck.toEqual(expectedReceipt(original));
  await savedProfile(fixture.serverId, fixture.changeRef);
  await savedProfile('another-server', fixture.changeRef);
  for (const member of [ActorId.Bob, administratorId]) {
    const result = await get(receiptUrl(fixture), member);
    const responseCheck = expect(refusalReply(result));
    responseCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  }
  const originalUrl = receiptUrl(fixture);
  for (const url of [receiptUrl(fixture, ConnectionExample.Missing),
    originalUrl.replace(fixture.profileId, 'different'),
    originalUrl.replace(fixture.serverId, 'different')]) {
    const result = await get(url);
    const responseCheck = expect(refusalReply(result));
    responseCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  }
  for (const key of ['ownerId', 'userId', extraQueryKey]) {
    const refused = await get(`${receiptUrl(fixture)}?${key}=alice`, ActorId.Bob);
    assert.equal(refused.statusCode, 400);
  }
  const body = await app.inject({ method: 'GET', url: receiptUrl(fixture),
    headers: { ...headers(), 'content-type': 'application/json' }, payload: { ownerId: ActorId.Alice } });
  assert.equal(body.statusCode, 400);
  assert.equal(body.headers['cache-control'], 'no-store');
}
it('keeps exact receipts private and refuses owner spoofing and extra input', isolation);

const corruptions = [BadRecord.Source, BadRecord.Principal, BadRecord.WrongEvent, BadRecord.Hash,
  BadRecord.Reference, BadRecord.Subject, BadRecord.Owner, BadRecord.Server,
  BadRecord.Profile, BadRecord.Activation, BadRecord.Malformed, BadRecord.Closed, BadRecord.Conflict,
    BadRecord.ChangedBy,
  BadRecord.Sequence, BadRecord.Generation, BadRecord.Time, BadRecord.Position, BadRecord.WrongPrincipal,
  BadRecord.ClosureConflict, BadRecord.ActivationConflict] as const;

/** Change only who made the request, its reference or the recorded time. */
function corruptIdentity(event: StoredEvent['event'], kind: typeof corruptions[number])
{
  if (kind === BadRecord.Source)
    event.source = 'other';
  if (kind === BadRecord.Principal)
    event.principal = { kind: MessageField.Human, id: ActorId.Bob };
  if (kind === BadRecord.WrongEvent)
    event.type = ProfileEvent.Refreshed;
  if (kind === BadRecord.Hash)
    event.id = 'wrong';
  if (kind === BadRecord.Reference)
    event.commandId = 'wrong';
  if (kind === BadRecord.Subject)
    event.subject = 'connection-alice-other-profile';
  if (kind === BadRecord.Time)
    event.time = privateCanary;
  if (kind === BadRecord.WrongPrincipal)
    event.principal = { kind: MessageField.System, id: ActorId.Alice };
}

/** Inject one inconsistency in the saved profile or its activation. */
function corruptProfile(
  data: Awaited<ReturnType<typeof savedProfile>>['data'],
  kind: typeof corruptions[number],
)
{
  if (kind === BadRecord.Owner)
    data.userId = ActorId.Bob;
  if (kind === BadRecord.Server)
    data.serverId = 'other';
  if (kind === BadRecord.Profile)
    data.profile = 'other';
  if (kind === BadRecord.Activation)
    data.activation.operationId = 'wrong';
  if (kind === BadRecord.Malformed)
    data.activation.uid = '';
  if (kind === BadRecord.ChangedBy)
    data.activation.changedBy = ActorId.Bob;
  if (kind === BadRecord.Sequence)
    data.activation.expectedSequence = 123;
  if (kind === BadRecord.Generation)
    data.activation.generation = 2;
}

/** Never confirm an inconsistent or contradictory record. */
async function corrupted(kind: typeof corruptions[number])
{
  const fixture = await savedProfile();
  const read = nats.store.readStream.bind(nats.store);

  /** Alter only the stream under test and leave the permission history intact. */
  async function* changed(subject: string, from?: number, deadline?: number)
  {
    for await (const row of read(subject, from, deadline)) {
      if (subject !== fixture.subject) {
        yield row;
        continue;
      }
      const event = structuredClone(row.event);
      const data = structuredClone(fixture.data);
      corruptIdentity(event, kind);
      corruptProfile(data, kind);
      if (kind === BadRecord.Position)
        row.sequence = 0;
      event.data = data;
      if (kind === BadRecord.Closed || kind === BadRecord.ClosureConflict) {
        event.type = ProfileEvent.Closed;
        event.data = { userId: ActorId.Alice, serverId: fixture.serverId, profile: fixture.profileId,
          operationId: event.id, generation: 1, expectedSequence: 0,
          appendUntil: 1, reason: closedAfterDeadline };
      }
      if (kind === BadRecord.ClosureConflict || kind === BadRecord.ActivationConflict) {
        yield row;
        event.id = 'other';
        event.commandId = 'other';
      }
      yield { ...row, event };
      if (kind === BadRecord.Conflict) {
        yield { sequence: row.sequence + 1, event: { ...event, id: 'other' } };
      }
    }
  }
  const changedSpy = vi.spyOn(nats.store, 'readStream');
  changedSpy.mockImplementation(changed);
  try {
    const response = await get(receiptUrl(fixture));
    assert.equal(response.statusCode, 404);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(corruptions)(
  'never confirms %s records or offers permission to resend', corrupted);

/** Check membership after reading the receipt and before returning it. */
async function loading(outcome: typeof outcomes[number])
{
  const fixture = await savedProfile();
  await checkAccess(fixture, outcome);
}
it.each(outcomes)(
  'checks membership once after %s history; removal wins and busy chats do not interfere', loading);

const invalidFields = ['revokedBy', 'reason', BadRecord.Sequence] as const;

/** Refuse a revocation whose recorded details do not match the original change. */
async function invalidRevoke(field: typeof invalidFields[number])
{
  const fixture = await savedProfile();
  const input: Parameters<typeof changePersonalConnection>[3] = { action: ProfileControl.Revoke,
    userId: ActorId.Alice, serverId: fixture.serverId,
    profileId: fixture.profileId, changeRef: revokedChange, expectedSequence: fixture.revision };
  await changePersonalConnection(nats.store, binding, ActorId.Alice, input);
  const read = nats.store.readStream.bind(nats.store);

  /** Replace one revocation field before the reader sees it. */
  async function* altered(subject: string, from?: number, deadline?: number)
  {
    for await (const row of read(subject, from, deadline)) {
      if (subject === fixture.subject && row.event.commandId === revokedChange) {
        const data = { userId: ActorId.Alice, serverId: fixture.serverId, profile: fixture.profileId,
          revokedBy: ActorId.Alice, reason: ConnectionExample.OwnerRequested,
            expectedSequence: fixture.revision,
          [field]: 'wrong' };
        yield { ...row, event: { ...row.event, data } };
      } else {
        yield row;
      }
    }
  }
  const alteredSpy = vi.spyOn(nats.store, 'readStream');
  alteredSpy.mockImplementation(altered);
  try {
    const result = await get(receiptUrl(fixture, revokedChange));
    const responseCheck = expect(refusalReply(result));
    responseCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(invalidFields)(
  'refuses owner revocation with invalid %s', invalidRevoke);
