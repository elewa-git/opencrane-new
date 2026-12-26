/** @file Read a saved profile choice without changing the member’s current connection. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { ProfileControl } from '@opencrane/events-connections/profiles';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { grantStream } from '@opencrane/authz/members';
import { readOwnSelectionChange } from '@opencrane/tools-accounts/selection-change';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { pgDb } from '@opencrane/projections/postgres';
import {
  changePersonalConnection, saveBearerConnection,
} from '@opencrane/models/bearer-connections';
import {
  changeConnectionSelection, readConnectionSelection,
} from '@opencrane/models/connection-selection';
import { sha256HexOfJson } from '@opencrane/events-digest';

import { waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import {
  AccessRole, ActorId, GrantResource, MessageField, SharedEvent,
} from '../../conversations/examples.ts';
import { AccountCommand, keySaveWindowMs } from '../account-examples.ts';
import { ConnectionExample, changeReply, refusalReply } from '../access/profile-responses.ts';
import {
  ProfileEvent, BadRecord, installedConnection, startupMs, administratorId,
} from '../../support/connections/profiles/receipt-examples.ts';
import {
  privateCanary, material, nats, storage, app, binding, initialise, close, headers,
  savedProfile, applyAccess, restart, restartWithNewConnection, get, readSubject, receiptUrl, stage,
    outcomes,
  checkAccess,
} from '../../support/connections/profiles/receipt-server.ts';

beforeAll(initialise, startupMs);
afterAll(close);

const testServerId = 'server';

/** Grant access to the published tool so the member can select this profile. */
async function saved()
{
  const { serverId, profileId, subject, revision, changeRef } = await savedProfile();
  const scope = grantStream(GrantResource.ToolServer, serverId);
  const grant = envelope('test', scope, SharedEvent.GrantGiven, {
    resourceType: GrantResource.ToolServer, resourceId: serverId, granteeKind: AccessRole.Member,
    granteeId: ActorId.Alice, grantedBy: administratorId,
  });
  await nats.seed([grant]);
  await applyAccess(grant);
  const url = `/api/my/tools/${serverId}/selection`;
  return { serverId, profileId, subject, revision, url, changeRef };
}

/** Require that looking up a saved choice leaves the log unchanged. */
async function getSelection(url: string, member: string = ActorId.Alice)
{
  const position = await nats.store.head();
  const response = await get(url, member);
  assert.equal(await nats.store.head(), position);
  return response;
}

/** Describe the recorded result using the original event and its saved position. */
function expectedReceipt(row: StoredEvent, action: typeof laterChanges[number],
  profileRevision: number, profileId: string)
{
  const receipt = { status: ConnectionExample.Confirmed, changeRef: row.event.commandId,
    eventId: row.event.id, eventType: ProfileEvent.Selected, recordedAt: row.event.time,
    sequence: row.sequence, action };
  if (action === ConnectionExample.Clear)
    return receipt;
  return { ...receipt, profileId, profileRevision };
}

const laterChanges = [ConnectionExample.Clear, AccountCommand.Select] as const;

/** Recover a lost reply even after another change and the duplicate window have passed. */
async function recoverOriginal(later: typeof laterChanges[number])
{
  const fixture = await saved();
  const subject = `connection-selection-alice-${fixture.serverId}`;
  const input = { action: AccountCommand.Select, serverId: fixture.serverId,
    connectionId: installedConnection,
    profileId: fixture.profileId, profileRevision: fixture.revision,
    changeRef: 'lost', expectedSequence: 0 };
  const append = nats.store.append.bind(nats.store);

  /** Discard the acknowledgement after the command has been recorded. */
  async function loseReply(command: Parameters<typeof append>[0]): Promise<never>
  {
    await append(command);
    throw new Error(privateCanary);
  }
  const loseReplySpy = vi.spyOn(nats.store, 'append');
  loseReplySpy.mockImplementationOnce(loseReply);
  const interrupted = expect(changeConnectionSelection(nats.store, binding, ActorId.Alice, input));
  await interrupted.rejects.toThrow(/^Selection unavailable$/u);
  vi.restoreAllMocks();
  const rows = await history(nats.store, subject, 'test');
  const original = rows[0];
  assert.ok(original);
  const clear = { action: ConnectionExample.Clear, serverId: fixture.serverId,
    connectionId: installedConnection,
    changeRef: 'later', expectedSequence: original.sequence };
  const next = later === ConnectionExample.Clear ? clear : { ...input, ...clear,
    action: AccountCommand.Select };
  await changeConnectionSelection(nats.store, binding, ActorId.Alice, next);
  await waitForDuplicateWindow(nats);
  const store = await restartWithNewConnection();
  const noAppend = vi.spyOn(store, 'append');
  const noHead = vi.spyOn(store, 'head');
  const reads = vi.spyOn(store, 'readStream');
  try {
    const response = await getSelection(receiptUrl(fixture, 'lost'));
    assert.equal(response.statusCode, 200);
    const expected = expectedReceipt(original, AccountCommand.Select, fixture.revision, fixture.profileId);
    const jsonCheck = expect(changeReply(response));
    jsonCheck.toEqual(expected);
    const latest = await history(nats.store, subject, 'test');
    const last = latest.at(-1);
    assert.ok(last);
    const latestResponse = await getSelection(receiptUrl(fixture, 'later'));
    const expectedLatest = expectedReceipt(last, later, fixture.revision, fixture.profileId);
    const jsonCheckAgain = expect(changeReply(latestResponse));
    jsonCheckAgain.toEqual(expectedLatest);
    const current = await readConnectionSelection(nats.store, binding, ActorId.Alice, fixture.serverId);
    const expectedStatus = later === ConnectionExample.Clear
      ? ConnectionExample.Unavailable : ConnectionExample.Unverified;
    assert.equal(current.status, expectedStatus);
    assert.equal(current.sequence, last.sequence);
    const noAppendCheck = expect(noAppend);
    noAppendCheck.not.toHaveBeenCalled();
    const noHeadCheck = expect(noHead);
    noHeadCheck.not.toHaveBeenCalled();
    const streams = reads.mock.calls.map(readSubject);
    const mapCheck = expect(streams);
    mapCheck.toEqual([
      subject, ConnectionExample.MemberStream, ConnectionExample.OwnershipStream, subject,
        ConnectionExample.MemberStream, ConnectionExample.OwnershipStream,
    ]);
  } finally {
    vi.restoreAllMocks();
    await restart();
  }
}
it.each(laterChanges)(
  'recovers each original choice after %s, a lost reply, restart and deduplication expiry',
  recoverOriginal);

/** Record the member’s choice and keep the original record for later assertions. */
async function chosen()
{
  const fixture = await saved();
  const input = { action: AccountCommand.Select, serverId: fixture.serverId,
    connectionId: installedConnection,
    profileId: fixture.profileId, profileRevision: fixture.revision,
    changeRef: fixture.changeRef, expectedSequence: 0 };
  await changeConnectionSelection(nats.store, binding, ActorId.Alice, input);
  const subject = `connection-selection-alice-${fixture.serverId}`;
  const rows = await history(nats.store, subject, 'test');
  const original = rows[0];
  assert.ok(original);
  return { ...fixture, subject, original };
}
const profileChanges = [AccountCommand.Rotate, ConnectionExample.Revoke, ConnectionExample.Disable] as const;

/** Preserve the old receipt after a profile change and removal of the tool grant. */
async function laterProfileChange(action: typeof profileChanges[number])
{
  const fixture = await chosen();
  const stageCredential = vi.fn(stage);
  const custody = { stage: stageCredential };
  if (action === AccountCommand.Rotate) {
    const input = { action, serverId: fixture.serverId, profileId: fixture.profileId,
      connectionId: installedConnection, changeRef: action, expectedSequence: fixture.revision,
      expectedGeneration: 1, appendUntil: Date.now() + keySaveWindowMs };
    await saveBearerConnection(nats.store, binding, ActorId.Alice, custody, input,
      material, pgDb(storage.queue));
  } else {
    const expectedSequence = action === ProfileControl.Disable ? 0 : fixture.revision;
    const actor = action === ProfileControl.Disable ? administratorId : ActorId.Alice;
    const input = { action, userId: ActorId.Alice, serverId: fixture.serverId,
      profileId: fixture.profileId, changeRef: action, expectedSequence };
    await changePersonalConnection(nats.store, binding, actor, input);
  }
  custody.stage.mockClear();
  const before = await readConnectionSelection(nats.store, binding, ActorId.Alice, fixture.serverId);
  assert.equal(before.status, ConnectionExample.Unavailable);
  const scope = grantStream(GrantResource.ToolServer, fixture.serverId);
  const revoked = envelope('test', scope, 'grant.revoked', {
    resourceType: GrantResource.ToolServer, resourceId: fixture.serverId, granteeKind: AccessRole.Member,
    granteeId: ActorId.Alice, revokedBy: administratorId,
  });
  await nats.seed([revoked]);
  await applyAccess(revoked);
  const response = await getSelection(receiptUrl(fixture));
  const expected = expectedReceipt(fixture.original, AccountCommand.Select, fixture.revision,
    fixture.profileId);
  const jsonCheck = expect(changeReply(response));
  jsonCheck.toEqual(expected);
  const stageCheck = expect(custody.stage);
  stageCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(fixture.subject), before.sequence);
}
it.each(profileChanges)(
  'keeps the original receipt after %s and tool grant loss without restoring selection',
  laterProfileChange);

const extraQueryKey = 'extra';

/** Keep receipts private and refuse requests that try to override the signed member. */
async function isolation()
{
  const fixture = await chosen();
  for (const member of [ActorId.Bob, administratorId]) {
    const result = await getSelection(receiptUrl(fixture), member);
    const responseCheck = expect(refusalReply(result));
    responseCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  }
  const originalUrl = receiptUrl(fixture);
  for (const url of [receiptUrl(fixture, ConnectionExample.Missing),
    originalUrl.replace(fixture.serverId, 'different')]) {
    const response = await getSelection(url);
    assert.equal(response.statusCode, 404);
    const jsonCheck = expect(refusalReply(response));
    jsonCheck.toEqual({ status: ConnectionExample.Unconfirmed });
  }
  for (const key of ['ownerId', 'userId', extraQueryKey]) {
    assert.equal((await getSelection(`${receiptUrl(fixture)}?${key}=alice`, ActorId.Bob)).statusCode, 400);
  }
  const malformed = originalUrl.replace(fixture.serverId, 'bad%20id');
  assert.equal((await getSelection(malformed)).statusCode, 400);
  const response = await app.inject({ url: receiptUrl(fixture), headers: headers(),
    payload: { ownerId: ActorId.Alice } });
  assert.equal(response.statusCode, 400);
  assert.equal(response.headers['cache-control'], 'no-store');
  const anonymous = await app.inject({ url: receiptUrl(fixture) });
  assert.equal(anonymous.statusCode, 401);
  assert.equal(anonymous.headers['cache-control'], 'no-store');
  const foreign = await app.inject({ url: receiptUrl(fixture), headers: headers(ActorId.Alice, 'other') });
  assert.equal(foreign.statusCode, 403);
  assert.equal(foreign.headers['cache-control'], 'no-store');
  const post = await app.inject({ method: 'POST', url: fixture.url, headers: headers() });
  assert.equal(post.statusCode, 403);
}
it('keeps choices private, treats missing as unknown and refuses extra input', isolation);

const corruptions = [ConnectionExample.SiloField, BadRecord.Source, BadRecord.WrongEvent,
  BadRecord.Principal, BadRecord.WrongPrincipal, BadRecord.Id, BadRecord.Reference, BadRecord.Subject,
  BadRecord.Time, BadRecord.Owner, BadRecord.Server, BadRecord.Sequence, BadRecord.Malformed,
    BadRecord.Legacy, BadRecord.Extra, BadRecord.Clear,
  BadRecord.Position, BadRecord.Duplicate, BadRecord.Conflict, BadRecord.ForeignMember,
    BadRecord.ForeignServer, BadRecord.Preceding] as const;

type SelectionPatch = {
  userId?: string;
  serverId?: string;
  expectedSequence?: number;
  profileRevision?: number | undefined;
  label?: string;
  action?: typeof ConnectionExample.Clear;
};

/** Never confirm an inconsistent or contradictory record. */
async function corrupted(kind: typeof corruptions[number])
{
  const fixture = await chosen();
  const row = structuredClone(fixture.original);
  const event = row.event;
  const ownerId: string = ActorId.Alice;
  const data = { userId: ownerId, serverId: fixture.serverId, connectionId: installedConnection,
    expectedSequence: 0, action: AccountCommand.Select, profileId: fixture.profileId,
    profileRevision: fixture.revision };
  const eventPatches: Partial<Record<typeof corruptions[number], Partial<StoredEvent['event']>>> = {
    [ConnectionExample.SiloField]: { silo: 'foreign' }, [BadRecord.Source]: { source: 'other' },
      [BadRecord.WrongEvent]: { type: ProfileEvent.Created },
    [BadRecord.Principal]: { principal: { kind: MessageField.Human, id: ActorId.Bob } },
    [BadRecord.WrongPrincipal]: { principal: { kind: MessageField.System, id: ActorId.Alice } },
    [BadRecord.Id]: { id: 'a'.repeat(64) }, [BadRecord.Reference]: { commandId: 'other' },
    [BadRecord.Subject]: { subject: 'connection-selection-alice-other' },
      [BadRecord.Time]: { time: privateCanary },
  };
  const dataPatches: Partial<Record<typeof corruptions[number], SelectionPatch>> = {
    [BadRecord.Owner]: { userId: ActorId.Bob }, [BadRecord.Server]: { serverId: 'other' },
    [BadRecord.Sequence]: { expectedSequence: 1 }, [BadRecord.Malformed]: { profileRevision: 0 },
    [BadRecord.Legacy]: { profileRevision: undefined }, [BadRecord.Extra]: { label: privateCanary },
    [BadRecord.Clear]: { action: ConnectionExample.Clear },
  };
  Object.assign(event, eventPatches[kind]);
  event.data = { ...data, ...dataPatches[kind] };
  if (kind === BadRecord.Position) {
    row.sequence = 0;
  }
  if (kind === BadRecord.ForeignMember || kind === BadRecord.ForeignServer) {
    if (kind === BadRecord.ForeignMember) {
      data.userId = ActorId.Bob;
    } else {
      data.serverId = 'another';
    }
    event.subject = `connection-selection-${data.userId}-${data.serverId}`;
    event.principal = { kind: MessageField.Human, id: data.userId };
    event.id = sha256HexOfJson(['test', event.subject, event.commandId]);
    event.data = data;
  }
  const read = nats.store.readStream.bind(nats.store);

  /** Alter only the stream under test and leave the permission history intact. */
  async function* changed(subject: string, from?: number, deadline?: number)
  {
    if (subject !== fixture.subject) {
      yield* read(subject, from, deadline);
      return;
    }
    if (kind === BadRecord.Preceding) {
      const id = sha256HexOfJson(['test', event.subject, 'earlier']);
      const earlier = { ...event, commandId: 'earlier', id };
      yield { sequence: row.sequence - 1, event: earlier };
    }
    yield row;
    if (kind === BadRecord.Duplicate) {
      yield row;
    }
    if (kind === BadRecord.Conflict) {
      const next = { ...data, expectedSequence: row.sequence };
      yield { sequence: row.sequence + 1, event: { ...event, data: next } };
    }
  }
  const changedSpy = vi.spyOn(nats.store, 'readStream');
  changedSpy.mockImplementation(changed);
  try {
    const response = await getSelection(receiptUrl(fixture));
    assert.equal(response.statusCode, kind === ConnectionExample.SiloField ? 503 : 404);
    const jsonCheck = expect(refusalReply(response));
    const status = kind === ConnectionExample.SiloField
      ? ConnectionExample.Unavailable : ConnectionExample.Unconfirmed;
    jsonCheck.toEqual({ status });
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(corruptions)(
  'never confirms %s records or offers permission to resend', corrupted);

/** Check membership after reading the receipt and before returning it. */
async function loading(outcome: typeof outcomes[number])
{
  const fixture = await chosen();
  await checkAccess(fixture, outcome);
}
it.each(outcomes)(
  'checks membership once after %s history; removal wins and busy chats preserve reads', loading);

const invalidInputs = [{ userId: ActorId.Bob }, { profileId: 'other' }, { changeRef: 'bad ref' }];

/** Reject malformed requests without writing to the event log. */
async function invalidReaderInput(extra: typeof invalidInputs[number])
{
  const input = { serverId: testServerId, changeRef: 'change', ...extra };
  const position = await nats.store.head();
  const rejected = expect(readOwnSelectionChange(nats.store, binding, ActorId.Alice, input));
  await rejected.rejects.toThrow();
  assert.equal(await nats.store.head(), position);
}
it.each(invalidInputs)(
  'rejects extra or malformed direct reader input %j', invalidReaderInput);
