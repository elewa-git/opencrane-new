/** @file Check that a prepared fact and its keys cannot outlive their authority. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import { keys, memberId, projection, scopeId, setup } from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { ActorId, MessageField, WorkStatus } from '../../../conversations/examples.ts';
import { memoryFixtureDirectory } from '../../../support/memory/facts/memory-directory.ts';
import { eventTypeSchema } from '../../../support/memory/mcp/contracts.ts';
import type { ChangedClaims } from '../../../support/memory/mcp/requests/change.types.ts';
import {
  admittedRemember,
  preparationTurn,
  recalledRemember,
  rememberedSchema,
} from '../../../support/memory/mcp/requests/remember.ts';
import { ContextExample } from '../../context/examples.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { MemoryExample, MemoryScope, MemoryStream } from '../examples.ts';

/** Withdraw a grant to a fact that the new command relies on. */
const withdrawnDependency = 'dependency';
/** Use a separate turn to test preparation reuse. */
const alternateTurn = 'preparation-turn';
/** Reconcile a record written before the command owner was stored. */
const legacyReceipt = 'legacy';

async function refusesPreparedWrite(change: typeof withdrawnDependency | typeof MemoryExample.Turn)
{
  let body = await recalledRemember(`prepared-${change}`);
  let overrides: ChangedClaims = {};
  const selectedTurn = change === MemoryExample.Turn ? alternateTurn : MemoryExample.Turn;
  if (change === MemoryExample.Turn) {
    const selected = await preparationTurn(body);
    body = selected.body;
    overrides = selected.overrides;
  }
  const dependency = body.params.arguments.dependsOn[0]!;
  const dependencyIdentity = { silo: MemoryExample.Silo, ...dependency,
    scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const originalCipher = crypto.createCipheriv;
  let prepared = false;
  function createCipher(...argumentsValue: Parameters<typeof originalCipher>)
  {
    const cipher = originalCipher(...argumentsValue);
    prepared = true;
    if (change === withdrawnDependency)
      keys.delete(dependencyIdentity);
    return cipher;
  }
  const cipher = vi.spyOn(crypto, 'createCipheriv');
  cipher.mockImplementationOnce(createCipher);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  let closed = false;
  async function readHead(subject?: string, deadline?: number)
  {
    if (change === MemoryExample.Turn && prepared && !closed) {
      closed = true;
      await setup.append(MemoryStream.Computer, 'computer.turn_closed', {
        assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer,
          conversationId: MemoryExample.Conversation,
        turnId: selectedTurn, requesterId: ActorId.Alice, task: MemoryExample.ChatTurn,
        payingGroupId: MemoryExample.PersonalPayer, status: WorkStatus.Completed });
    }
    return originalHead(subject, deadline);
  }
  const head = vi.spyOn(setup.nats.store, 'head');
  head.mockImplementation(readHead);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await admittedRemember(body, overrides)).statusCode, 403);
    assert.equal(prepared, true);
    for (const [command] of append.mock.calls) {
      assert.notEqual(eventTypeSchema.parse(command.event).type, MemoryExample.Written);
    }
    const hash = crypto.createHash('sha256');
    hash.update(JSON.stringify([MemoryExample.Silo, DeliveryExample.Agent, ActorId.Alice, scopeId,
      body.params.arguments.commandId]));
    const memoryId = hash.digest('hex');
    const identity = { silo: MemoryExample.Silo, scopeId, scopeKind: MemoryScope.Person,
      ownerId: ActorId.Alice, memoryId, revision: 1 };
    assert.equal(keys.status(identity), 'destroyed');
    assert.equal(existsSync(`${memoryFixtureDirectory(setup)}/command-${memoryId}.json`), false);
  } finally {
    append.mockRestore();
    head.mockRestore();
    cipher.mockRestore();
    if (change === withdrawnDependency)
      await setup.runner.rebuild(projection);
  }
}

async function dependencyRace()
{
  await refusesPreparedWrite('dependency');
}

it('rechecks dependencies after preparing the new revision key', dependencyRace);

/** Cover partial, unconfirmed and older command records while their keys are still present. */
const recoveryStages = [ContextExample.Prepared, DeliveryExample.Unconfirmed, legacyReceipt] as const;

async function recoveryCleanup(stage: typeof recoveryStages[number])
{
  const body = await recalledRemember(`agent-recovery-${stage}`);
  const unavailable = { status: DeliveryExample.Unavailable, cause: new Error('Unavailable') };
  const append = vi.spyOn(setup.nats.store, 'append');
  append.mockResolvedValueOnce(unavailable);
  let response: Awaited<ReturnType<typeof admittedRemember>>;
  try {
    response = await admittedRemember(body);
    assert.equal(response.statusCode, 200, response.body);
    const appendCheck = expect(append);
    appendCheck.toHaveBeenCalledTimes(1);
  } finally {
    append.mockRestore();
  }
  const receipt = rememberedSchema.parse(response.json()).result.structuredContent;
  assert.equal(receipt.outcome, DeliveryExample.Unconfirmed);
  const directory = memoryFixtureDirectory(setup);
  const { commandJournal } = await import('@opencrane/memory-command-recovery/journal');
  const { reconcileCommands } = await import('@opencrane/memory-changes/recovery');
  const journal = commandJournal(directory, receipt.memoryId);
  const entry = journal.read()!;
  const identity = entry.identity;
  const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: directory };
  if (stage === legacyReceipt) {
    const hash = crypto.createHash('sha256');
    hash.update(JSON.stringify([MemoryExample.Silo, MessageField.Human, ActorId.Alice, scopeId,
      entry.commandId]));
    const humanId = hash.digest('hex');
    const legacy = { ...entry, identity: { ...identity, memoryId: humanId },
      stage: ContextExample.Prepared };
    const { principalKind: _principal, ...oldEntry } = legacy;
    journal.remove();
    const file = `${directory}/command-${humanId}.json`;
    writeFileSync(file, JSON.stringify(oldEntry));
    keys.provision(oldEntry.identity);
    await reconcileCommands(memory);
    assert.equal(existsSync(file), false);
    assert.equal(keys.status(oldEntry.identity), 'destroyed');
    keys.delete(identity);
    return;
  }
  journal.save({ ...entry, stage, appendUntil: 0 });
  if (stage === DeliveryExample.Unconfirmed) {
    await reconcileCommands(memory);
    assert.notEqual(journal.read(), null);
    assert.equal(keys.status(identity), 'available');
    const advanced = { ...identity, memoryId: `advance-${stage}` };
    keys.provision(advanced);
    await setup.append(`scope-${scopeId}`, MemoryExample.Written, {
      schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
      memoryId: advanced.memoryId, revision: 1, kind: DeliveryExample.Fact, pinned: false,
      expiresAt: null, sources: [], dependsOn: [],
      ...keys.encrypt(advanced, 'Another scope event') });
  }
  await reconcileCommands(memory);
  assert.equal(journal.read(), null);
  assert.equal(keys.status(identity), 'destroyed');
  await setup.runner.run(projection);
}

it.each(recoveryStages)(
  'cleans recovery records only after a definite failure: %s', recoveryCleanup);

async function closedDuringWrite()
{
  await refusesPreparedWrite(MemoryExample.Turn);
}

it('refuses a turn closed during write preparation', closedDuringWrite);
