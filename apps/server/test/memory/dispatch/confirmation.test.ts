/** @file Prevent dispatch if a final access check can no longer confirm a loaded fact. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { history } from '@opencrane/event-store/event-history';
import * as decisionAccess from '@opencrane/models-decisions-activity';

import { LoadedChange } from '../../support/memory/dispatch/memory-dispatch-changes.types.ts';
import { MemoryStream, MemoryExample, MemoryEvent } from '../mcp/examples.ts';
import { DispatchExample } from '../../support/memory/dispatch/examples.ts';
import {
  setup, scopeId, useMemoryDispatch, directRecall, seedRecallFact, changeLoadedMemory,
  toolCall, toolHeaders, toolRoute, prepareExternalTool,
} from '../../support/memory/dispatch/installation.ts';

useMemoryDispatch();

const finalAccessRaces = [
  { destination: DispatchExample.Model, timing: DispatchExample.During },
  { destination: 'tool', timing: DispatchExample.During },
  { destination: DispatchExample.Model, timing: DispatchExample.After },
  { destination: 'tool', timing: DispatchExample.After },
  { destination: DispatchExample.ToolSend, timing: DispatchExample.During },
  { destination: DispatchExample.ToolSend, timing: DispatchExample.After },
] as const;

/** Recheck the saved facts at the last point before dispatch. */
async function refusesForgetAtFinalAccess(race: typeof finalAccessRaces[number])
{
  if (race.destination !== DispatchExample.Model)
    await prepareExternalTool();
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  let dispatches = setup.actor.state.dispatches.length;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let armed = false;
  let scopeSampled = false;
  let paused = false;

  /** Stop only the operation under test while its permission changes. */
  async function pauseOnce()
  {
    if (paused)
      return;
    paused = true;
    entered.resolve();
    await release.promise;
  }
  const head = setup.nats.store.head.bind(setup.nats.store);

  /** Insert the competing change at the membership check. */
  async function pauseMemberRead(...args: Parameters<typeof head>)
  {
    const position = await head(...args);
    if (armed && args[0] === `scope-${scopeId}`)
      scopeSampled = true;
    if (armed && scopeSampled && args[0] === MemoryStream.Member && race.timing === DispatchExample.During) {
      await pauseOnce();
    }
    return position;
  }
  const confirm = decisionAccess.confirmDecisionAccess;

  /** Insert the competing change after the permission check. */
  async function pauseAfterAccess(...args: Parameters<typeof confirm>)
  {
    await confirm(...args);
    if (armed && scopeSampled && race.timing === DispatchExample.After)
      await pauseOnce();
  }
  const admit = setup.actor.admitDispatch.bind(setup.actor);

  /** Start observing access checks when dispatch reaches admission. */
  async function armAtAdmission<Args extends Parameters<typeof admit>>(
    ...args: Args
  )
  {
    if (race.destination !== DispatchExample.ToolSend)
      armed = true;
    const result = await admit(args[0], args[1], args[2], args[3], args[4]);
    if (race.destination === DispatchExample.ToolSend) {
      // Pause the later MCP send check, after the separate budget permission was saved.
      dispatches = setup.actor.state.dispatches.length;
      armed = true;
    }
    return result;
  }
  const headSpy = vi.spyOn(setup.nats.store, 'head');
  headSpy.mockImplementation(pauseMemberRead);
  const accessSpy = vi.spyOn(decisionAccess, 'confirmDecisionAccess');
  accessSpy.mockImplementation(pauseAfterAccess);
  const admitSpy = vi.spyOn(setup.actor, 'admitDispatch');
  admitSpy.mockImplementation(armAtAdmission);
  const pending = race.destination === DispatchExample.Model ? setup.call()
    : setup.call(toolHeaders, toolCall, toolRoute);
  try {
    await entered.promise;
    await changeLoadedMemory(LoadedChange.Forget);
    release.resolve();
    const response = await pending;
    const refusal = expect.soft(response.status, response.text);
    refusal.toBe(403);
    const upstreamCalls = expect.soft(setup.received());
    upstreamCalls.toBe(0);
    const unchanged = expect.soft(setup.actor.state.dispatches);
    unchanged.toHaveLength(dispatches);
    if (race.destination === DispatchExample.Model) {
      assert.equal(setup.actor.state.reservations.length, 1);
    } else {
      assert.equal(setup.actor.state.reservations.length, 0);
    }
    for (const reservation of setup.actor.state.reservations) {
      const charge = expect.soft(reservation.settledCents);
      charge.toBe(0);
    }
    let admissions = 0;
    for await (const row of setup.nats.store.readStream('mcp-fixture')) {
      if (row.event.type === MemoryEvent.Admitted)
        admissions++;
    }
    const admissionCount = expect.soft(admissions);
    admissionCount.toBe(0);
  } finally {
    release.resolve();
    await pending;
    headSpy.mockRestore();
    accessSpy.mockRestore();
    admitSpy.mockRestore();
  }
}
it.each(finalAccessRaces)(
  'refuses $destination when a loaded forget is saved $timing final access',
  refusesForgetAtFinalAccess);

/** Refuse dispatch when a replay cannot account for all saved facts. */
async function refusesDamagedScopeHistory(
  damage: typeof DispatchExample.Backwards | typeof DispatchExample.Incomplete,
)
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  await changeLoadedMemory(LoadedChange.Forget, 'unloaded-older');
  const scopeSubject = `scope-${scopeId}`;
  const olderPosition = await setup.nats.store.head(scopeSubject);
  const olderRows = await history(setup.nats.store, scopeSubject, MemoryExample.Silo);
  const olderRow = olderRows.at(-1)!;
  await changeLoadedMemory(LoadedChange.Forget, 'unloaded-newer');
  const position = await setup.nats.store.head(scopeSubject);
  let armed = false;
  const admit = setup.actor.admitDispatch.bind(setup.actor);

  /** Apply the simulated history problem during admission only. */
  async function damageAtAdmission<Args extends Parameters<typeof admit>>(
    ...args: Args
  )
  {
    armed = true;
    if (damage === DispatchExample.Incomplete)
      await changeLoadedMemory(LoadedChange.Forget, 'unloaded-last');
    return admit(args[0], args[1], args[2], args[3], args[4]);
  }
  const head = setup.nats.store.head.bind(setup.nats.store);

  /** Supply the saved position seen by the restarting reader. */
  async function restoredPosition(...args: Parameters<typeof head>)
  {
    if (armed && args[0] === scopeSubject && damage === DispatchExample.Backwards)
      return olderPosition;
    return head(...args);
  }
  const read = setup.nats.store.readStream.bind(setup.nats.store);
  /** Drop evidence from the selected replay while preserving all other streams. */
  async function* damagedHistory(...args: Parameters<typeof read>)
  {
    if (armed && args[0] === scopeSubject) {
      assert.equal(args[1], position + 1);
      // Simulate a restored older snapshot, or a read missing its newest event.
      if (damage === DispatchExample.Backwards)
        yield olderRow;
      return;
    }
    yield* read(...args);
  }
  const admission = vi.spyOn(setup.actor, 'admitDispatch');
  admission.mockImplementation(damageAtAdmission);
  const headSpy = vi.spyOn(setup.nats.store, 'head');
  headSpy.mockImplementation(restoredPosition);
  const readSpy = vi.spyOn(setup.nats.store, 'readStream');
  readSpy.mockImplementation(damagedHistory);
  const dispatches = setup.actor.state.dispatches.length;
  try {
    const response = await setup.call();
    assert.equal(response.status, 403, response.text);
    const textCheck = expect(response.text);
    textCheck.toContain('memory_context_unavailable');
    assert.equal(setup.received(), 0);
    assert.equal(setup.actor.state.dispatches.length, dispatches);
    assert.equal(setup.actor.state.reservations.length, 1);
    assert.equal(setup.actor.state.reservations[0]?.settledCents, 0);
  } finally {
    admission.mockRestore();
    headSpy.mockRestore();
    readSpy.mockRestore();
  }
}
it.each([DispatchExample.Backwards, DispatchExample.Incomplete] as const)(
  'refuses loaded memory with %s scope history at final admission', refusesDamagedScopeHistory);

/** Expire the loaded fact during final confirmation. */
async function expiresDuringFinalAccess()
{
  const expires = Date.now() + 60_000;
  await seedRecallFact(DispatchExample.PrivateFact, new Date(expires).toISOString());
  assert.equal((await directRecall('load')).statusCode, 200);
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(expires - 1);
  let armed = false;
  let advanced = false;
  const admit = setup.actor.admitDispatch.bind(setup.actor);

  /** Start observing access checks when dispatch reaches admission. */
  async function armAtAdmission<Args extends Parameters<typeof admit>>(
    ...args: Args
  )
  {
    armed = true;
    return admit(args[0], args[1], args[2], args[3], args[4]);
  }
  const confirm = decisionAccess.confirmDecisionAccess;

  /** Move the clock after ordinary permission checks have succeeded. */
  async function advanceAfterAccess(...args: Parameters<typeof confirm>)
  {
    await confirm(...args);
    if (armed) {
      clock.mockReturnValue(expires);
      advanced = true;
    }
  }
  const admission = vi.spyOn(setup.actor, 'admitDispatch');
  admission.mockImplementation(armAtAdmission);
  const access = vi.spyOn(decisionAccess, 'confirmDecisionAccess');
  access.mockImplementation(advanceAfterAccess);
  const dispatches = setup.actor.state.dispatches.length;
  try {
    const response = await setup.call();
    assert.equal(advanced, true);
    assert.equal(response.status, 403, response.text);
    const textCheck = expect(response.text);
    textCheck.toContain('memory_context_unavailable');
    assert.equal(setup.received(), 0);
    assert.equal(setup.actor.state.dispatches.length, dispatches);
    assert.equal(setup.actor.state.reservations.length, 1);
    assert.equal(setup.actor.state.reservations[0]?.settledCents, 0);
  } finally {
    clock.mockRestore();
    admission.mockRestore();
    access.mockRestore();
  }
}
it('refuses loaded memory when expiry advances during final confirmation', expiresDuringFinalAccess);

/** Keep the original deadline when loaded facts repeatedly change. */
async function refusesUnsettledMemoryAtDeadline()
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const clock = vi.spyOn(performance, 'now');
  let armed = false;
  let rounds = 0;
  let originalDeadline: number | undefined;
  const admit = setup.actor.admitDispatch.bind(setup.actor);

  /** Start observing access checks when dispatch reaches admission. */
  async function armAtAdmission<Args extends Parameters<typeof admit>>(
    ...args: Args
  )
  {
    armed = true;
    return admit(args[0], args[1], args[2], args[3], args[4]);
  }
  const confirm = decisionAccess.confirmDecisionAccess;

  /** Save a new change after each successful access check. */
  async function changeAfterEachAccess(...args: Parameters<typeof confirm>)
  {
    await confirm(...args);
    if (!armed)
      return;
    originalDeadline ??= args[1].deadline;
    assert.equal(args[1].deadline, originalDeadline);
    rounds += 1;
    await changeLoadedMemory(LoadedChange.Forget, `unloaded-${rounds}`);
    if (rounds === 3)
      clock.mockReturnValue(originalDeadline);
  }
  const admission = vi.spyOn(setup.actor, 'admitDispatch');
  admission.mockImplementation(armAtAdmission);
  const access = vi.spyOn(decisionAccess, 'confirmDecisionAccess');
  access.mockImplementation(changeAfterEachAccess);
  const dispatches = setup.actor.state.dispatches.length;
  try {
    const response = await setup.call();
    assert.equal(rounds, 3);
    assert.equal(response.status, 503, response.text);
    const textCheck = expect(response.text);
    textCheck.toContain('Decision audit unavailable');
    assert.equal(setup.received(), 0);
    assert.equal(setup.actor.state.dispatches.length, dispatches);
    assert.equal(setup.actor.state.reservations.length, 1);
    assert.equal(setup.actor.state.reservations[0]?.settledCents, undefined);
  } finally {
    clock.mockRestore();
    admission.mockRestore();
    access.mockRestore();
  }
}
it('refuses repeated memory changes at the original access deadline',
  refusesUnsettledMemoryAtDeadline);
