/** @file Recheck facts and permissions on the next model or tool request. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { createEventStore } from '@opencrane/event-store/jetstream';
import { BudgetActor } from '@opencrane/budgets-actor';
import { startTestDecision } from '@opencrane/models-requests-fixture/decision';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { messageObjectSchema } from '@opencrane/protocol-json';

import {
  checkDispatchScopeReads, seedMemoryChange,
} from '../../support/memory/dispatch/memory-dispatch-changes.ts';
import {
  loadedChanges, LoadedChange,
} from '../../support/memory/dispatch/memory-dispatch-changes.types.ts';
import { ActorId, MessageField } from '../../conversations/examples.ts';
import { DeliveryExample } from '../delivery/examples.ts';
import {
  MemoryTool, MemoryStream, MemoryExample, MemoryServer,
} from '../mcp/examples.ts';
import { DispatchExample } from '../../support/memory/dispatch/examples.ts';
import {
  setup, backendRequests, scopeId, route, headers, renewCredentials, useMemoryDispatch,
  recallCall, directRecall, savedContext, seedRecallFact, changeLoadedMemory, toolCall,
  toolHeaders, toolRoute, prepareExternalTool, memoryPass, dispatchMemory,
} from '../../support/memory/dispatch/installation.ts';

useMemoryDispatch();

/** Prevent a model call from using a withdrawn fact. */
async function refusesForgottenLoadedFact()
{
  await seedRecallFact();
  const recalled = await directRecall('loaded-before-model');
  assert.equal(recalled.statusCode, 200, recalled.body);
  const forgotten = { scopeId, memoryId: DispatchExample.PrivateFact };
  await setup.append(`scope-${scopeId}`, DeliveryExample.Forgotten, forgotten);
  const response = await setup.call();
  assert.equal(response.status, 403, response.text);
  assert.equal(setup.received(), 0);
  assert.equal(setup.actor.state.reservations.length, 0);
  assert.equal(setup.actor.state.dispatches.length, 1);
}
it('refuses a model call after a loaded fact is forgotten', refusesForgottenLoadedFact);

/** Apply loaded fact checks to model calls and both tool routes. */
async function refusesChangedLoadedMemory(change: LoadedChange)
{
  await prepareExternalTool();
  await seedRecallFact('first-fact');
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const dispatches = setup.actor.state.dispatches.length;
  const received = backendRequests;
  await changeLoadedMemory(change);
  const model = await setup.call();
  assert.equal(model.status, 403, model.text);
  const tool = await setup.call(toolHeaders, toolCall, toolRoute);
  assert.equal(tool.status, 403, tool.text);
  const memory = await setup.call(headers, recallCall('next'), route);
  assert.equal(memory.status, 403, memory.text);
  assert.equal(setup.received(), 0);
  assert.equal(backendRequests, received);
  assert.equal(setup.actor.state.reservations.length, 0);
  assert.equal(setup.actor.state.dispatches.length, dispatches);
}
it.each(loadedChanges)('refuses model, tool and recall after loaded memory %s',
  refusesChangedLoadedMemory);

/** Check the exact boundary at which the loaded fact expires. */
async function checksExpiryAtUse(offset: number)
{
  const expires = Date.now() + 60_000;
  await seedRecallFact(DispatchExample.PrivateFact, new Date(expires).toISOString());
  assert.equal((await directRecall('load')).statusCode, 200);
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(expires + offset);
  try {
    const response = await setup.call();
    assert.equal(response.status, offset === -1 ? 200 : 403, response.text);
    assert.equal(setup.received(), offset === -1 ? 1 : 0);
  } finally {
    clock.mockRestore();
  }
}
it.each([-1, 0])('checks loaded expiry at use, offset %s ms', checksExpiryAtUse);

/** Follow references when checking a loaded fact. */
async function refusesForgottenDependency()
{
  await seedRecallFact('dependency');
  const dependency = { scopeId, memoryId: 'dependency', revision: 1 };
  await seedRecallFact('a-derived', null, [dependency]);
  assert.equal((await directRecall('load', 1)).statusCode, 200);
  const expected = [{ scopeId, memoryId: 'a-derived', revision: 1 }];
  const responseCheck = expect((await savedContext()).memoryContext?.references);
  responseCheck.toEqual(expected);
  await changeLoadedMemory(LoadedChange.Forget, 'dependency');
  assert.equal((await setup.call()).status, 403);
  assert.equal(setup.received(), 0);
}
it('refuses a loaded fact with a forgotten dependency', refusesForgottenDependency);

/** Race an authorised call against a later loss of permission. */
async function changesBeforeFinalConfirm(change: LoadedChange,
  destination: typeof DispatchExample.Model | typeof MemoryTool.Recall)
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const dispatches = setup.actor.state.dispatches.length;
  const received = backendRequests;
  const admit = setup.actor.admitDispatch.bind(setup.actor);
  const seedMemoryEvents = setup.nats.seed.bind(setup.nats);
  const saveConcurrentMemoryChange = seedMemoryChange.bind(undefined, seedMemoryEvents);

  /** Apply the competing write while admission is pending. */
  async function changeBeforeConfirm<Args extends Parameters<typeof admit>>(
    ...args: Args
  )
  {
    await changeLoadedMemory(change, DispatchExample.PrivateFact, saveConcurrentMemoryChange);
    return admit(args[0], args[1], args[2], args[3], args[4]);
  }
  const spy = vi.spyOn(setup.actor, 'admitDispatch');
  spy.mockImplementation(changeBeforeConfirm);
  try {
    const response = destination === DispatchExample.Model ? await setup.call()
      : await setup.call(headers, recallCall('next'), route);
    assert.equal(response.status, 403, response.text);
    assert.equal(setup.received(), 0);
    assert.equal(backendRequests, received);
    assert.equal(setup.actor.state.dispatches.length, dispatches);
    for (const reservation of setup.actor.state.reservations) {
      assert.equal(reservation.settledCents, 0);
    }
  } finally {
    spy.mockRestore();
  }
}
it.each([LoadedChange.Forget, LoadedChange.AssistantRead] as const)(
  'refuses %s saved before model admission', refusesModelRace);

/** Recheck the selected Memory change before a model call. */
async function refusesModelRace(change: LoadedChange)
{
  await changesBeforeFinalConfirm(change, DispatchExample.Model);
}
it.each([LoadedChange.Forget, LoadedChange.MemberMcp] as const)(
  'refuses %s saved before MCP confirmSend', refusesRecallRace);

/** Recheck the selected Memory change before another recall. */
async function refusesRecallRace(change: LoadedChange)
{
  await changesBeforeFinalConfirm(change, MemoryTool.Recall);
}

/** Keep access when a different fact or conversation changes. */
async function allowsUnrelatedChanges()
{
  await prepareExternalTool();
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  await seedRecallFact(DeliveryExample.Unloaded);
  await changeLoadedMemory(LoadedChange.Correct, DeliveryExample.Unloaded);
  const message = { conversationId: MemoryExample.Conversation, authorId: ActorId.Alice,
    authorKind: MessageField.Human,
    utterance: 'Saved conversation prose', contentType: MessageField.Text };
  await setup.append(MemoryStream.Conversation, 'message.posted', message);
  const upload = { conversationId: MemoryExample.Conversation, fileId: 'upload', uploadedBy: ActorId.Alice,
    name: 'note.txt', size: 5, sha256: 'a'.repeat(64), mime: 'text/plain',
    objectKey: 'test/conversation/upload' };
  await setup.append(MemoryStream.Conversation, 'file.uploaded', upload);
  const response = await setup.call();
  assert.equal(response.status, 200, response.text);
  const tool = await setup.call(toolHeaders, toolCall, toolRoute);
  assert.equal(tool.status, 200, tool.text);
  assert.equal(setup.received(), 2);
}
it('allows calls after an unloaded correction, a message and an upload', allowsUnrelatedChanges);

/** Avoid reading Memory scopes until the turn has loaded a fact. */
async function ignoresUnusedMemoryGrants()
{
  await prepareExternalTool();
  await changeLoadedMemory(LoadedChange.AssistantRead);
  await changeLoadedMemory(LoadedChange.MemberMcp);
  const read = setup.nats.store.readStream.bind(setup.nats.store);
  /** Catch a full scope read on a turn with no private references. */
  async function* noScopes(...args: Parameters<typeof read>)
  {
    const subjectCheck = expect(args[0]);
    subjectCheck.not.toMatch(/^scope-/u);
    yield* read(...args);
  }
  const spy = vi.spyOn(setup.nats.store, 'readStream');
  spy.mockImplementation(noScopes);
  try {
    assert.equal((await setup.call()).status, 200);
    assert.equal((await setup.call(toolHeaders, toolCall, toolRoute)).status, 200);
  } finally {
    spy.mockRestore();
  }
}
it('reads no scopes and ignores memory grants without loaded references', ignoresUnusedMemoryGrants);

/** Check withdrawal using only events read by restarted services. */
async function refusesAfterColdReplay()
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const pending = await memoryPass(recallCall('pending'), MemoryTool.Recall);
  await changeLoadedMemory(LoadedChange.Forget);
  const coldStore = await createEventStore(setup.nats.connection);
  const facts = await readChatFacts(coldStore, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  assert.equal(facts.memoryContext?.executionAvailable, false);
  const actor = new BudgetActor(coldStore, MemoryExample.Silo);
  await actor.start();
  const identity = { ...setup.identity, memory: setup.tokens };
  const decision = await startTestDecision(actor, identity, setup.binding,
    { dispatchOptions: setup.dispatchOptions });
  try {
    const request = { method: 'POST', headers: setup.headers, body: JSON.stringify({
      model: MemoryServer.Model, input: 'Hello', stream: true, max_output_tokens: 128 }) };
    const response = await fetch(`${decision.url}/authorize`, request);
    assert.equal(response.status, 403);
    const refused = messageObjectSchema.parse(await response.json());
    const refusedCheck = expect(refused);
    refusedCheck.toMatchObject({ error: 'memory_context_unavailable' });
    assert.equal(response.headers.get('x-reservation-id'), null);
    const dispatchHeaders = { 'x-opencrane-mcp-permit': pending };
    const dispatchRequest = { method: 'POST', headers: dispatchHeaders,
      body: JSON.stringify(recallCall('pending')) };
    const replay = await fetch(`${decision.dispatchUrl}/dispatch${route}`, dispatchRequest);
    assert.equal(replay.status, 403);
    assert.equal(setup.actor.state.reservations.length, 0);
    assert.equal(setup.received(), 0);
  } finally {
    await decision.close();
  }
}
it('refuses loaded memory after cold decision and summary replay', refusesAfterColdReplay);

/** Distinguish new changes from facts that were already checked. */
async function checksOnlyNewScopeRows(revoke: boolean, cold: boolean)
{
  await setup.slowDecisions();
  await renewCredentials();
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  await checkDispatchScopeReads(setup, scopeId, revoke, cold);
}
it.each([[false, false], [true, false]])('reads saved scope changes and checks new rows, revoke=%s',
  checksOnlyNewScopeRows);

/** Replay the saved scope before starting the timed permission check. */
async function coldScope()
{
  await checksOnlyNewScopeRows(true, true);
}
it('reads a cold scope before the short access check', coldScope);

/** Reject a pass issued before the set of loaded facts changed. */
async function refusesPassAfterAnotherRecall()
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const pending = recallCall('pending');
  const permit = await memoryPass(pending, MemoryTool.Recall);
  assert.equal((await directRecall('another')).statusCode, 200);
  const dispatches = setup.actor.state.dispatches.length;
  const received = backendRequests;
  const response = await dispatchMemory(permit, pending);
  assert.equal(response.status, 403);
  assert.equal(backendRequests, received);
  assert.equal(setup.actor.state.dispatches.length, dispatches);
}
it('refuses an old pass after another recall changes loaded evidence', refusesPassAfterAnotherRecall);
