/** @file Check personal MCP key ownership, rotation and refusal before storage or append. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { it, vi } from 'vitest';
import { z } from 'zod';

import { history } from '@opencrane/event-store/event-history';
import {
  changeConnectionSelection,
  readConnectionSelection,
} from '@opencrane/models/connection-selection';
import { savePersonalKey } from '@opencrane/tools-credentials-personal/save';

import { AccountCommand, AccountHint, keySaveWindowMs, stagedKey } from '../account-examples.ts';
import { AccessRole, ActorId } from '../../conversations/examples.ts';
import { personalKeyFixture } from '../../support/connections/personal-key.ts';

type Setup = Awaited<ReturnType<typeof personalKeyFixture>>;

const fixtureTimeoutMs = 120_000;
const identityRefused = /Identity not verified/;
const creationEvent = 'connection.created';
const created = z.object({ type: z.literal(creationEvent) });
const quoteTool = { toolName: 'read_fixture_quote' };
const revoke = 'revoke';
const RevocationPoint = {
  Stage: 'stage',
  Append: 'append',
} as const;

/** Obtain the connection id from the published policy, as the settings page would. */
async function newKeyCommand(setup: Setup)
{
  const policy = await setup.publish();
  assert.ok(policy.connectionId);
  return {
    action: AccountCommand.Create,
    serverId: setup.serverId,
    connectionId: policy.connectionId,
    profileId: AccountCommand.Profile,
    changeRef: randomUUID(),
    expectedSequence: 0,
    expectedGeneration: 0,
    appendUntil: Date.now() + keySaveWindowMs,
  };
}

/** Simulate a successful write without keeping any key material. */
function stageKey()
{
  return Promise.resolve(stagedKey);
}

/** Use Alice's account throughout so a failed save cannot leave an unnoticed profile. */
function profileStream(setup: Setup)
{
  return `connection-${ActorId.Alice}-${setup.serverId}-${AccountCommand.Profile}`;
}

/** Check both the absence of new events and the absence of a first profile. */
async function expectNoProfile(setup: Setup)
{
  const stream = profileStream(setup);
  const sequence = await setup.nats.store.head(stream);
  assert.equal(sequence, 0);
}

/** Follow the selected key across a change of user and then a change of key. */
async function verifiedKeyIsAvailable()
{
  const setup = await personalKeyFixture();
  const input = await newKeyCommand(setup);
  await setup.grant(ActorId.Alice);
  await setup.grant(ActorId.Bob);
  const custody = { stage: stageKey };
  const dependencies = { custody, db: setup.db, verify: setup.verify };
  const first = { command: input, material: setup.accounts[0].key };
  const store = setup.nats.store;
  const saved = await savePersonalKey(store, setup.binding, ActorId.Alice, dependencies, first);
  const stream = profileStream(setup);
  const rows = await history(store, stream, setup.binding.silo);
  const recorded = JSON.stringify(rows);
  assert.equal(recorded.includes(first.material), false);
  const selection = {
    action: AccountCommand.Select,
    serverId: setup.serverId,
    connectionId: input.connectionId,
    profileId: AccountCommand.Profile,
    profileRevision: saved.sequence,
    expectedSequence: 0,
    changeRef: randomUUID(),
  };
  await changeConnectionSelection(store, setup.binding, ActorId.Alice, selection);
  const selected = await readConnectionSelection(store, setup.binding, ActorId.Alice,
    setup.serverId, quoteTool);
  assert.equal(selected.status, 'verified');
  const missing = await readConnectionSelection(store, setup.binding, ActorId.Bob,
    setup.serverId, quoteTool);
  assert.equal(missing.status, AccountHint.Unavailable);
  const rotation = {
    ...input,
    action: AccountCommand.Rotate,
    changeRef: randomUUID(),
    expectedSequence: saved.sequence,
    expectedGeneration: 1,
  };
  const replacement = { command: rotation, material: setup.accounts[1].key };
  await savePersonalKey(store, setup.binding, ActorId.Alice, dependencies, replacement);
  const changed = await readConnectionSelection(store, setup.binding, ActorId.Alice,
    setup.serverId, quoteTool);
  assert.equal(changed.status, AccountHint.Unavailable);
}
it('verifies a saved bearer through the reviewed identity tool for its own member only',
  verifiedKeyIsAvailable, fixtureTimeoutMs);

/** Recheck the grant and registration at Gateway even when Server submits a valid key. */
async function refusesStaleReference()
{
  const setup = await personalKeyFixture();
  const policy = await setup.publish();
  assert.ok(policy.connectionId);
  const candidate = {
    memberId: ActorId.Alice,
    serverId: setup.serverId,
    connectionId: policy.connectionId,
    sequence: policy.sequence,
    silo: setup.binding.silo,
    material: setup.accounts[0].key,
  };
  const connections = setup.remote.connections();
  await assert.rejects(setup.verify(candidate), identityRefused);
  await setup.grant(ActorId.Alice);
  const anotherSilo = { ...candidate, silo: 'another-silo' };
  const anotherConnection = { ...candidate, connectionId: 'another-connection' };
  const outdated = { ...candidate, sequence: policy.sequence - 1 };
  for (const mismatch of [anotherSilo, anotherConnection, outdated])
    await assert.rejects(setup.verify(mismatch), identityRefused);
  assert.equal(setup.remote.connections(), connections);
  assert.equal(await setup.verify(candidate), setup.accounts[0].account);
  assert.equal(setup.remote.connections(), connections + 1);
  await expectNoProfile(setup);
}
it('checks access and the saved reference independently at Gateway',
  refusesStaleReference, fixtureTimeoutMs);

/** Keep a denied key off the network and an invalid one out of storage. */
async function refuseInvalidOrUngrantableKey()
{
  const setup = await personalKeyFixture();
  const command = await newKeyCommand(setup);
  const stage = vi.fn(stageKey);
  const custody = { stage };
  const dependencies = { custody, db: setup.db, verify: setup.verify };
  const connectionsBeforeCheck = setup.remote.connections();
  const denied = { command, material: setup.accounts[0].key };
  const forbidden = savePersonalKey(setup.nats.store, setup.binding, ActorId.Alice,
    dependencies, denied);
  await assert.rejects(forbidden);
  assert.equal(setup.remote.connections(), connectionsBeforeCheck);
  await setup.grant(ActorId.Alice);
  const invalid = { command, material: randomUUID() };
  const unverified = savePersonalKey(setup.nats.store, setup.binding, ActorId.Alice,
    dependencies, invalid);
  await assert.rejects(unverified, identityRefused);
  assert.equal(stage.mock.calls.length, 0);
  await expectNoProfile(setup);
}
it('refuses to check an ungranted key or save a key whose identity check fails',
  refuseInvalidOrUngrantableKey, fixtureTimeoutMs);

/** Withdraw Alice's grant at either of the last two points where a save can be refused. */
async function refuseGrantRevokedSave(when: typeof RevocationPoint[keyof typeof RevocationPoint])
{
  const setup = await personalKeyFixture();
  const command = await newKeyCommand(setup);
  await setup.grant(ActorId.Alice);

  /** Withdraw the grant between the successful identity check and the final access check. */
  async function stage()
  {
    if (when === RevocationPoint.Stage)
      await setup.grant(ActorId.Alice, AccessRole.Member, revoke);
    return stagedKey;
  }

  let reachedAppend = false;
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);

  /** Withdraw the grant after the access check and before the store accepts the event. */
  async function append(request: Parameters<typeof setup.nats.store.append>[0])
  {
    const saving = created.safeParse(request.event);
    if (when === RevocationPoint.Append && saving.success)
    {
      reachedAppend = true;
      await setup.grant(ActorId.Alice, AccessRole.Member, revoke);
    }
    return originalAppend(request);
  }

  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(append);
  const dependencies = { custody: { stage }, db: setup.db, verify: setup.verify };
  const input = { command, material: setup.accounts[0].key };
  try
  {
    const save = savePersonalKey(setup.nats.store, setup.binding, ActorId.Alice, dependencies, input);
    if (when === RevocationPoint.Append)
    {
      await assert.rejects(save, /Connection append unconfirmed/);
      assert.equal(reachedAppend, true);
    }
    else
      await assert.rejects(save, /Selection access unavailable/);
    await expectNoProfile(setup);
  }
  finally
  {
    spy.mockRestore();
  }
}

/** Check revocation during secret storage. */
async function refuseGrantRevokedDuringStage()
{
  await refuseGrantRevokedSave(RevocationPoint.Stage);
}

/** Check revocation at the event store. */
async function refuseGrantRevokedAtAppend()
{
  await refuseGrantRevokedSave(RevocationPoint.Append);
}
it('refuses the save when its grant is revoked while custody stages the checked key',
  refuseGrantRevokedDuringStage, fixtureTimeoutMs);
it('binds its final grant check to the append', refuseGrantRevokedAtAppend, fixtureTimeoutMs);

/** Encode every character so the reply cannot be checked by a single direct comparison. */
function percentEncode(value: string)
{
  let encoded = '';
  for (const character of value)
  {
    const code = character.charCodeAt(0);
    encoded += `%${code.toString(16)}`;
  }
  return encoded;
}

/** Echo the entire key as the account name. */
function directEcho(key: string)
{
  return key;
}

/** Escape the key twice to check nested encodings. */
function nestedEcho(key: string)
{
  const encoded = percentEncode(key);
  return encoded.replaceAll('%', '%25');
}

/** Include a recognisable fragment inside a plausible account name. */
function substringEcho(key: string)
{
  const fragment = key.slice(4, 12);
  return `account-${percentEncode(fragment)}`;
}

/** Refuse any credential-bearing subject before the first private or public write. */
async function refuseCredentialSubject(subject: (key: string) => string)
{
  const setup = await personalKeyFixture(undefined, subject);
  const command = await newKeyCommand(setup);
  await setup.grant(ActorId.Alice);
  const stage = vi.fn(stageKey);
  const append = vi.spyOn(setup.nats.store, 'append');
  const dependencies = { custody: { stage }, db: setup.db, verify: setup.verify };
  const input = { command, material: setup.accounts[0].key };
  try
  {
    const save = savePersonalKey(setup.nats.store, setup.binding, ActorId.Alice, dependencies, input);
    await assert.rejects(save, identityRefused);
    assert.equal(stage.mock.calls.length, 0);
    assert.equal(append.mock.calls.length, 0);
    await expectNoProfile(setup);
  }
  finally
  {
    append.mockRestore();
  }
}
const credentialEchoes = [directEcho, percentEncode, nestedEcho, substringEcho];
it.each(credentialEchoes)('refuses credential-bearing identity subject %s before staging or append',
  refuseCredentialSubject, fixtureTimeoutMs);
