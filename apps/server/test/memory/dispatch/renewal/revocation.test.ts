/** @file Test permission changes while Server signs or checks a renewal. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { history } from '@opencrane/event-store/event-history';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import * as decisionAccess from '@opencrane/models-decisions-activity';

import { LoadedChange } from '../../../support/memory/dispatch/memory-dispatch-changes.types.ts';
import { ActorId } from '../../../conversations/examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { MemoryStream, MemoryExample } from '../../mcp/examples.ts';
import { DispatchExample } from '../../../support/memory/dispatch/examples.ts';
import {
  setup, scopeId, useMemoryDispatch, directRecall, seedRecallFact, changeLoadedMemory,
} from '../../../support/memory/dispatch/installation.ts';
import { renewalBridge } from '../../../support/memory/dispatch/renewal-bridge.ts';

useMemoryDispatch();

const renewalAccessChanges = [
  { subject: MemoryStream.Member, type: DispatchExample.MemberRemoved,
    data: { memberId: ActorId.Alice, removedBy: ActorId.Alice } },
  { subject: 'assistant-assistant', type: DispatchExample.SettingsChanged,
    data: { assistantId: MemoryExample.Assistant, active: false } },
];

/** Reject a token if access to the conversation changes during renewal. */
async function refusesIdentityDuringRenewal(change: typeof renewalAccessChanges[number])
{
  const bridge = await renewalBridge();
  let signed = false;
  const issue = setup.tokens.turn.bind(setup.tokens);

  /** Record when the final permission check can be observed. */
  async function markSigning(input: Parameters<typeof issue>[0])
  {
    const result = await issue(input);
    signed = true;
    return result;
  }
  const confirm = decisionAccess.confirmDecisionAccess;

  /** Remove a permission during the last access check. */
  async function removeBeforeFinalCheck(...args: Parameters<typeof confirm>)
  {
    if (signed) {
      signed = false;
      await setup.append(change.subject, change.type, change.data);
    }
    return confirm(...args);
  }
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  issuance.mockImplementationOnce(markSigning);
  const access = vi.spyOn(decisionAccess, 'confirmDecisionAccess');
  access.mockImplementation(removeBeforeFinalCheck);
  try {
    const refused = { type: ContextExample.Acknowledged, sequence: 1,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toEqual(refused);
    const issued = expect(issuance);
    issued.toHaveBeenCalledOnce();
  } finally {
    access.mockRestore();
    issuance.mockRestore();
    await bridge.close();
  }
}
it.each(renewalAccessChanges)(
  'refuses turn renewal when $type arrives during the final activity check',
  refusesIdentityDuringRenewal);

/** Recheck grants that change while reading the loaded scope. */
async function refusesRevocationDuringFinalScopeRead(change: LoadedChange)
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge();
  try {
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toHaveProperty('token');
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let signed = false;
    let finalAccessChecked = false;
    let paused = false;
    const issue = setup.tokens.turn.bind(setup.tokens);

    /** Record when the final permission check can be observed. */
    async function markSigning(input: Parameters<typeof issue>[0])
    {
      const result = await issue(input);
      signed = true;
      return result;
    }
    const confirm = decisionAccess.confirmDecisionAccess;

    /** Record that the final access check has begun. */
    async function observeAccess(...args: Parameters<typeof confirm>)
    {
      await confirm(...args);
      if (signed)
        finalAccessChecked = true;
    }
    const head = setup.nats.store.head.bind(setup.nats.store);

    /** Apply the withdrawal while renewal is reading the scope. */
    async function pauseScopeRead(...args: Parameters<typeof head>)
    {
      const position = await head(...args);
      if (finalAccessChecked && !paused && args[0] === `scope-${scopeId}`) {
        paused = true;
        entered.resolve();
        await release.promise;
      }
      return position;
    }
    const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
    issuance.mockImplementationOnce(markSigning);
    const access = vi.spyOn(decisionAccess, 'confirmDecisionAccess');
    access.mockImplementation(observeAccess);
    const heads = vi.spyOn(setup.nats.store, 'head');
    heads.mockImplementation(pauseScopeRead);
    const pending = bridge.exchange(2);
    try {
      await entered.promise;
      await changeLoadedMemory(change);
      release.resolve();
      const reply = await pending;
      const refused = { type: ContextExample.Acknowledged, sequence: 2,
        refused: 'memory_context_unavailable' };
      const replyCheck = expect(reply);
      replyCheck.toEqual(refused);
      const replyCheckAgain = expect(reply);
      replyCheckAgain.not.toHaveProperty('token');
      const withoutField = expect(reply);
      withoutField.not.toHaveProperty('context');
      const issued = expect(issuance);
      issued.toHaveBeenCalledOnce();
    } finally {
      release.resolve();
      await pending;
      heads.mockRestore();
      access.mockRestore();
      issuance.mockRestore();
    }
  } finally {
    await bridge.close();
  }
}
it.each([LoadedChange.AssistantRead, LoadedChange.MemberMcp] as const)(
  'refuses turn renewal when %s is revoked during the final scope read',
  refusesRevocationDuringFinalScopeRead);

type MemoryBoundaryTiming = typeof DispatchExample.ScopeRead | typeof DispatchExample.AccessRead;

/** Compare edits before and after the last scope check. */
async function checkRenewalMemoryBoundary(
  change: typeof LoadedChange.Correct | typeof LoadedChange.Forget,
  timing: MemoryBoundaryTiming,
)
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge();
  try {
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toHaveProperty('token');
    const issue = setup.tokens.turn.bind(setup.tokens);
    let signed = false;
    let scopeReads = 0;
    let changed = false;

    /** Record when the final permission check can be observed. */
    async function markSigning(input: Parameters<typeof issue>[0])
    {
      const result = await issue(input);
      signed = true;
      return result;
    }
    const head = setup.nats.store.head.bind(setup.nats.store);

    /** Save a competing fact edit at the requested point in renewal. */
    async function changeAtBoundary(...args: Parameters<typeof head>)
    {
      if (signed && args[0] === `scope-${scopeId}`) {
        scopeReads += 1;
        // Save before the second read so its exact position includes the change.
        if (scopeReads === 2 && timing === DispatchExample.ScopeRead) {
          changed = true;
          await changeLoadedMemory(change);
        }
      }
      const position = await head(...args);
      if (signed && scopeReads === 2 && !changed && args[0] === MemoryStream.Member
        && timing === DispatchExample.AccessRead) {
        // Finish saving while the final access read is still waiting to return.
        changed = true;
        await changeLoadedMemory(change);
      }
      return position;
    }
    const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
    issuance.mockImplementationOnce(markSigning);
    const heads = vi.spyOn(setup.nats.store, 'head');
    heads.mockImplementation(changeAtBoundary);
    try {
      const reply = await bridge.exchange(2);
      assert.equal(changed, true);
      const issued = expect(issuance);
      issued.toHaveBeenCalledOnce();
      let refusedSequence = 2;
      if (timing === DispatchExample.AccessRead) {
        // Order changes saved after the final access read after this renewal.
        // Release no memory text here; refuse those changes at the next confirmation.
        assert.equal(scopeReads, 2);
        const replyCheck = expect(reply);
        replyCheck.toHaveProperty('token', expect.any(String));
        const replyCheckAgain = expect(reply);
        replyCheckAgain.not.toHaveProperty('context');
        const withoutField = expect(reply);
        withoutField.not.toHaveProperty(MemoryExample.Refused);
        refusedSequence = 3;
      } else {
        const replyCheck = expect(reply);
        replyCheck.toEqual({ type: ContextExample.Acknowledged, sequence: 2,
          refused: 'memory_context_unavailable' });
        const replyCheckAgain = expect(reply);
        replyCheckAgain.not.toHaveProperty('token');
        const withoutField = expect(reply);
        withoutField.not.toHaveProperty('context');
      }
      heads.mockRestore();
      issuance.mockClear();
      const refused = { type: ContextExample.Acknowledged, sequence: refusedSequence,
        refused: 'memory_context_unavailable' };
      const next = await bridge.exchange(refusedSequence);
      const nextCheck = expect(next);
      nextCheck.toEqual(refused);
      const nextCheckAgain = expect(next);
      nextCheckAgain.not.toHaveProperty('token');
      const nextReply = expect(next);
      nextReply.not.toHaveProperty('context');
      const issuanceCheck = expect(issuance);
      issuanceCheck.not.toHaveBeenCalled();
      const exchangeCheck = expect(await bridge.exchange(refusedSequence));
      exchangeCheck.toEqual(refused);
    } finally {
      heads.mockRestore();
      issuance.mockRestore();
    }
  } finally {
    await bridge.close();
  }
}

/** Defer a later edit to the next access check. */
async function allowsMemoryChangeAfterScopeBoundary(
  change: typeof LoadedChange.Correct | typeof LoadedChange.Forget,
)
{
  await checkRenewalMemoryBoundary(change, DispatchExample.AccessRead);
}
it.each([LoadedChange.Correct, LoadedChange.Forget] as const)(
  'allows %s during the final access read but refuses the next turn renewal',
  allowsMemoryChangeAfterScopeBoundary);

/** Detect an edit visible during the final scope check. */
async function refusesMemoryChangeAtScopeBoundary(
  change: typeof LoadedChange.Correct | typeof LoadedChange.Forget,
)
{
  await checkRenewalMemoryBoundary(change, DispatchExample.ScopeRead);
}
it.each([LoadedChange.Correct, LoadedChange.Forget] as const)(
  'refuses turn renewal when %s is visible at the last scope-position read',
  refusesMemoryChangeAtScopeBoundary);

/** Withhold the token after the turn loses its Memory context. */
async function refusesTerminalMemoryDuringSigning(
  action: typeof ContextExample.Invalidated | typeof ContextExample.Ended,
)
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const rows = await history(setup.nats.store, MemoryStream.Conversation, MemoryExample.Silo);
  let prepared: z.infer<typeof memoryContextRecordedEventSchema> | undefined;
  for (const row of rows) {
    if (row.event.type !== ContextExample.Recorded)
      continue;
    const recorded = memoryContextRecordedEventSchema.parse(row.event);
    if (recorded.data.action === ContextExample.Prepared)
      prepared = recorded;
  }
  if (!prepared)
    throw new Error('Memory preparation missing from fixture');
  const reason = action === ContextExample.Ended ? ContextExample.Ended : DispatchExample.AccessChanged;
  const terminal = { ...prepared.data, action, reason };
  const id = randomUUID();
  // Keep the server writer required by memory evidence.
  const terminalEvent = { ...prepared, id, commandId: id, data: terminal };
  memoryContextRecordedEventSchema.parse(terminalEvent);
  const bridge = await renewalBridge();
  const issue = setup.tokens.turn.bind(setup.tokens);

  /** End or invalidate the context before returning the signature. */
  async function endDuringSigning(input: Parameters<typeof issue>[0])
  {
    const result = await issue(input);
    await setup.nats.seed([terminalEvent]);
    return result;
  }
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  issuance.mockImplementationOnce(endDuringSigning);
  try {
    const refused = { type: ContextExample.Acknowledged, sequence: 1,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toEqual(refused);
    const issued = expect(issuance);
    issued.toHaveBeenCalledOnce();
  } finally {
    issuance.mockRestore();
    await bridge.close();
  }
}
it.each([ContextExample.Invalidated, ContextExample.Ended] as const)(
  'refuses turn renewal when memory becomes %s during signing',
  refusesTerminalMemoryDuringSigning);

/** Refuse a signature completed at the original deadline. */
async function refusesRenewalAtOriginalDeadline()
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge();
  const confirm = decisionAccess.confirmDecisionAccess;
  let originalDeadline: number | undefined;

  /** Remember the exact time limit of the initial check. */
  async function captureDeadline(...args: Parameters<typeof confirm>)
  {
    originalDeadline ??= args[1].deadline;
    return confirm(...args);
  }
  const clock = vi.spyOn(performance, 'now');
  const issue = setup.tokens.turn.bind(setup.tokens);

  /** Reach the deadline while the credential is being signed. */
  async function expireDuringSigning(input: Parameters<typeof issue>[0])
  {
    const result = await issue(input);
    if (originalDeadline === undefined)
      throw new Error('Access check did not run');
    clock.mockReturnValue(originalDeadline);
    return result;
  }
  const access = vi.spyOn(decisionAccess, 'confirmDecisionAccess');
  access.mockImplementation(captureDeadline);
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  issuance.mockImplementationOnce(expireDuringSigning);
  try {
    const refused = { type: ContextExample.Acknowledged, sequence: 1,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toEqual(refused);
    const issued = expect(issuance);
    issued.toHaveBeenCalledOnce();
  } finally {
    clock.mockRestore();
    access.mockRestore();
    issuance.mockRestore();
    await bridge.close();
  }
}
it('refuses turn renewal when signing reaches the original access deadline',
  refusesRenewalAtOriginalDeadline);
