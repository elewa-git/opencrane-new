/** @file Verify permission and spending when the first turn requests its credentials. */

import '../../../../support/memory/delivery/observation/process.ts';
import '../../../../support/memory/delivery/initial/mocks.ts';
import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { history } from '@opencrane/event-store/event-history';
import { readChatFacts } from '@opencrane/conversations-history-summary';

import type { TurnCredentials } from '../../../../../src/chat/credentials/turn-credentials.types.ts';
import { releaseTurnCredentials } from '../../../../../src/chat/credentials/turn-credentials.ts';
import { recordReport } from '../../../../../src/chat/reports/reports.ts';
import { bridgeContext, canary } from '../../../../support/memory/delivery/initial-delivery-example.ts';
import { ActorId, SharedEvent, MessageField, Execution } from '../../../../conversations/examples.ts';
import { DeliveryExample } from '../../examples.ts';
import { NativeTool } from '../../../tools/native-examples.ts';
import { correction, removal } from '../../../withdrawal/examples.ts';
import { InitialExample } from '../../../../support/memory/delivery/initial/examples.ts';
import {
  setup, options, keys, useInitialMemory, fact, state, keyOrAccessChange,
} from '../../../../support/memory/delivery/initial/installation.ts';
import {
  admitted, credentialMessage, credentials,
} from '../../../../support/memory/delivery/initial/permissions.ts';

useInitialMemory();

/** Deliver loaded facts once and avoid resending them after a reconnect. */
async function initialCredentials(count: number)
{
  if (count)
    await fact();
  await credentialMessage();
  const sign = setup.tokens.turn.bind(setup.tokens);

  /** Interleave the requested change with signing the turn credential. */
  async function signing(input: Parameters<typeof sign>[0])
  {
    assert.equal((await state())?.initialLoaded, true);
    return sign(input);
  }
  const signed = vi.spyOn(setup.tokens, 'turn');
  signed.mockImplementation(signing);
  const acknowledgement: TurnCredentials = {};
  await credentials(acknowledgement);
  const acknowledgementCheck = expect(acknowledgement);
  acknowledgementCheck.not.toHaveProperty('refused');
  const responseResult = expect(acknowledgement['token']);
  responseResult.toBeTruthy();
  const responseCheck = expect(acknowledgement['initialInput']);
  responseCheck.toContain(InitialExample.Question);
  const responseCheckAgain = expect(acknowledgement['initialInput']);
  responseCheckAgain.toContain('Initial personal memory follows');
  if (count)
    {
      const responseResult = expect(acknowledgement['initialInput']);
      responseResult.toContain(canary);
    }
  const acknowledgementCheckAgain = expect(acknowledgement);
  acknowledgementCheckAgain.not.toHaveProperty('context');
  assert.equal(setup.received(), 0);
  const cold = await createEventStore(setup.nats.connection);
  options.store = cold;
  const repeated: TurnCredentials = {};
  await credentials(repeated);
  const repeatedCheck = expect(repeated);
  repeatedCheck.toEqual({ refused: InitialExample.ContextUnavailable });
  const signedCalls = expect(signed);
  signedCalls.toHaveBeenCalledTimes(1);
  const stringifyCheck = expect(JSON.stringify(await history(cold, InitialExample.Conversation, 'test')));
  stringifyCheck
    .not.toContain(canary);
}
it.each([0, 1])('loads %i facts before signing and never resends on cold reconnect',
  initialCredentials);

/** Withhold a signature if the original access no longer holds. */
async function changedWhileSigning(kind: string)
{
  await fact();
  await credentialMessage();
  const sign = setup.tokens.turn.bind(setup.tokens);

  /** Interleave the requested change with signing the turn credential. */
  async function signing(input: Parameters<typeof sign>[0])
  {
    const grant = await sign(input);
    await keyOrAccessChange(kind);
    return grant;
  }
  const turnSpy = vi.spyOn(setup.tokens, 'turn');
  turnSpy.mockImplementation(signing);
  const acknowledgement: TurnCredentials = {};
  await credentials(acknowledgement);
  const acknowledgementCheck = expect(acknowledgement);
  acknowledgementCheck.toHaveProperty('refused');
  const acknowledgementCheckAgain = expect(acknowledgement);
  acknowledgementCheckAgain.not.toHaveProperty('token');
  const acknowledgementResult = expect(acknowledgement);
  acknowledgementResult.not.toHaveProperty('initialInput');
  const acknowledgementResultAgain = expect(acknowledgement);
  acknowledgementResultAgain.not.toHaveProperty('context');
}
it.each([correction, removal, DeliveryExample.Removed, DeliveryExample.Replacement,
  InitialExample.Withdrawn, InitialExample.Closed])(
  'releases neither input nor credentials after %s during signing', changedWhileSigning);

/** Count the whole escaped credential frame against its size limit. */
async function oversizedCredentials()
{
  await fact();
  await credentialMessage('"'.repeat(65_000));
  const acknowledgement: TurnCredentials = {};
  await credentials(acknowledgement);
  const acknowledgementCheck = expect(acknowledgement);
  acknowledgementCheck.toEqual({ refused: InitialExample.ContextUnavailable });
}
it('refuses the complete escaped credential frame above 120 KiB', oversizedCredentials);

/** Do not expose private history to work admitted without Memory. */
async function memoryFreeCredentials()
{
  await fact();
  await credentialMessage();
  keys.makeDirectoryPublic();
  const acknowledgement: TurnCredentials = {};
  await credentials(acknowledgement, NativeTool.MemoryFree);
  const responseResult = expect(acknowledgement['token']);
  responseResult.toBeTruthy();
  const acknowledgementCheck = expect(acknowledgement);
  acknowledgementCheck.not.toHaveProperty('context');
  const acknowledgementCheckAgain = expect(acknowledgement);
  acknowledgementCheckAgain.not.toHaveProperty('initialInput');
  assert.equal(await state(), undefined);
}
it('gives explicit memory-free work no history or memory block', memoryFreeCredentials);

/** Apply spending limits to the reported usage for the complete input. */
async function admitsCompleteInput()
{
  await fact(DeliveryExample.Fact, 'Remember these words. '.repeat(150));
  await credentialMessage();
  const acknowledgement: TurnCredentials = {};
  await credentials(acknowledgement);
  const acknowledgementCheck = expect(acknowledgement);
  acknowledgementCheck.not.toHaveProperty('refused');
  const body = { model: admitted.model, input: acknowledgement['initialInput'],
    max_output_tokens: 2000, stream: true };
  const request = { method: 'POST', headers: setup.headers, body: JSON.stringify(body) };
  const response = await fetch(`${setup.options.decisionUrl}/authorize`, request);
  assert.equal(response.status, 200);
  const reservation = setup.actor.state.reservations[0]!;
  assert.equal(reservation.amountCents, 0);
  assert.equal(Number.isSafeInteger(reservation.amountCents), true);
  const rootBinding = { requesterId: ActorId.Alice, conversationId: 'conversation', turnId: 'next',
    threadId: 'next-thread', assistantId: NativeTool.Assistant, computerId: 'computer', generation: 1,
    payingGroupId: 'personal-default', allowanceCents: 1 };
  const root = await setup.actor.setRootAllowance(rootBinding);
  assert.equal(Number.isSafeInteger(root.allowanceCents), true);
  const nextCall = { ...reservation.call, requestId: undefined, turnId: 'next', threadId: 'next-thread' };
  const id = await setup.actor.beginCall(nextCall, undefined, undefined, root.rootId);
  await setup.actor.effect(id, { inputTokens: 110_000, outputTokens: 0 });
  const receipts = await history(setup.nats.store, 'effect-' + id, 'test');
  await setup.actor.settleRecorded(id, receipts[0]!.event.id);
  const rejection = expect(setup.actor.beginCall(nextCall,
    undefined, undefined, root.rootId));
  await rejection.rejects.toThrow('Root budget refused');
  assert.equal(setup.received(), 0);
}
it('admits memory input without a hold and applies root limits after reported usage',
  admitsCompleteInput);

/** Never issue initial input to an uncertain replay of a private turn. */
async function refusesUncertainStart()
{
  await credentialMessage();
  const acknowledgement: TurnCredentials = {};
  await credentials(acknowledgement, Execution.Restricted, true);
  const acknowledgementCheck = expect(acknowledgement);
  acknowledgementCheck.toEqual({ refused: InitialExample.ContextUnavailable });
  assert.equal(await state(), undefined);
}
it('never upgrades a replayed private start even before initial evidence exists',
  refusesUncertainStart);

/** Reject another start when the keys have lost their original protection. */
async function refusesLaterStartAfterKeyLoss()
{
  const message = { conversationId: 'conversation', authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, ...({ utterance: 'Numbered question' }) };
  const saved = await setup.append(InitialExample.Conversation, 'message.posted', message);
  const report = { conversationId: 'conversation', turnId: saved.id, threadId: 'numbered-thread',
    assistantId: NativeTool.Assistant, sequence: 1, previousSequence: 0,
    type: SharedEvent.TurnStarted, executionMode: Execution.Restricted };
  await recordReport(options.store, bridgeContext, report);
  const input = { ...report, status: InitialExample.Started };
  const turn = await turnCommand(options.store, bridgeContext, input);
  assert.equal(turn?.executionMode, Execution.Restricted);
  if (!turn)
    throw new Error('Missing admitted fixture turn');
  keys.makeDirectoryPublic();
  const signed = vi.spyOn(setup.tokens, 'turn');
  const delivered = vi.fn<(reply: TurnCredentials) => void>();
  const bridgeOptions = { ...options };
  for (const sequence of [1, 2]) {
    const retry = { ...report, sequence, previousSequence: sequence - 1 };
    if (sequence > 1)
      await recordReport(options.store, bridgeContext, retry);
    const acknowledgement: TurnCredentials = {};
    const credentialDelivery = {
      report: retry, binding: turn,
      acknowledgement, deliverInitial: delivered,
    };
    await releaseTurnCredentials(bridgeOptions, bridgeContext, setup.tokens, credentialDelivery);
    const acknowledgementCheck = expect(acknowledgement);
    acknowledgementCheck.toEqual({ refused: InitialExample.ContextUnavailable });
    const facts = await readChatFacts(options.store, 'test', 'conversation', saved.id);
    assert.equal(facts.memoryContext, undefined);
  }
  const signedCheck = expect(signed);
  signedCheck.not.toHaveBeenCalled();
  const deliveredCheck = expect(delivered);
  deliveredCheck.not.toHaveBeenCalled();
}
it('refuses a later numbered start after keys become public before preparation',
  refusesLaterStartAfterKeyLoss);
