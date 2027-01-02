import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { afterEach, assert, it, vi } from 'vitest';
import { until } from '@opencrane/authz-fixture';
import { grantStream } from '@opencrane/authz/members';
import { BudgetActor } from '@opencrane/budgets-actor';
import type { ChildStartRequest } from '@opencrane/models-decisions-commands/types';
import { conversationHistoryFixture } from '@opencrane/models-runtime-fixture';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { computerChannel } from '../../../../../computer/test/support/bridge/channel.ts';
import { activateRequestedChild } from '@opencrane/conversations-children-requests/activation';
import { allocateChildRoot } from '@opencrane/conversations-children-requests/root';
import { addChildFirstInput } from '@opencrane/conversations-children-requests/first-input';
import { createRequestedChild, requestChild } from '@opencrane/conversations-children-requests';
import { startRecordedChild } from '@opencrane/computers-lifecycle/child-start';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import { startTestDecision } from '@opencrane/models-requests-fixture/decision';
import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';
import {
  AccessCase, BridgeCommand, Execution, GrantResource, MessageField, SessionFrame, SharedEvent,
} from '../../examples.ts';
import { ChildCharge, ChildStartFailure } from './recovery-cases.ts';

/** Restore the real client even when the intercepted reply assertion fails. */
function restoreClient()
{
  vi.restoreAllMocks();
}
afterEach(restoreClient);

type Failure = typeof ChildStartFailure[keyof typeof ChildStartFailure];

async function preservesPreparedChild(failure: Failure)
{
  const context = await summonFixture();
  const actor = new BudgetActor(context.nats.store, 'test');
  const selected = { computerId: 'child-computer', generation: 1 };
  const computer = { ...selected, assistantId: 'helper' };
  const server = createServer();
  let link: Awaited<ReturnType<typeof connectBridge>> | undefined;
  let decision: Awaited<ReturnType<typeof startTestDecision>> | undefined;
  let channel: ReturnType<typeof computerChannel>['channel'] | undefined;
  let closeSession: (() => void) | undefined;
  let available = failure !== ChildStartFailure.Service;
  let attempts = 0;
  let completedAttempts = 0;
  let lostReply = false;
  let nativeStarts = 0;
  try {
    for (const [granteeKind, granteeId] of [['member', 'alice'], ['assistant', 'helper']]) {
      await context.append(grantStream(GrantResource.Model, 'gpt-6.1-sol'), SharedEvent.GrantGiven,
        { resourceType: GrantResource.Model, resourceId: 'gpt-6.1-sol', granteeKind, granteeId,
          grantedBy: 'alice' });
    }
    await context.append('computer-helper', SharedEvent.ComputerClaimed,
      { ...computer, tokenId: 'token:child' }, false);
    await context.append('computer-helper', SharedEvent.ComputerReady,
      { ...computer, podUid: 'child-pod' }, false);
    await actor.start(10_000, 10_000, 'payer');
    const input = { ...await context.parent(), payingGroupId: 'payer',
      allowanceBoundCents: 1000 };
    const intent = await requestChild(context.options, 'alice', input);
    const saved = childRequestedDataSchema.parse(intent.event.data);
    const created = await createRequestedChild(context.options, 'alice', input);
    await context.auth.handler.handle(created.event, context.db);
    await addChildFirstInput(context.options, 'alice', input);
    await activateRequestedChild(context.options, 'alice', input, 1);
    const threadId = saved.firstInputId;
    const selection = { ...selected, threadId };
    if (failure === ChildStartFailure.Capacity) {
      await actor.configure({ scope: AccessCase.Global, dailyCeilingCents: 1,
        ceilingCents: 1, setBy: 'alice' });
      await allocateChildRoot(context.options, actor, 'alice', input, 1, selection);
      const other = { ...computer, requesterId: 'alice', payingGroupId: 'payer',
        conversationId: 'other', turnId: 'other', threadId: 'other',
        model: 'gpt-6.1-sol', priceTableId, contextDigest: '0'.repeat(64) };
      const id = await actor.beginCall(other);
      const charge = { reservationId: id, permitId: id, settledCents: 1, outcome: ChildCharge.Settled,
        resolvedBy: 'alice', evidence: [{ kind: ChildCharge.Receipt, reference: 'receipt',
          digest: '0'.repeat(64), amountCents: 1 }] };
      const event = envelope('test', `effect-${id}`, 'effect.resolved', charge);
      await actor.settle({ ...event, principal: { kind: MessageField.Human, id: 'alice' } });
    }
    /** Record each admission attempt, including one whose response never reaches Server. */
    async function childStart(value: ChildStartRequest)
    {
      attempts++;
      try {
        if (!available)
          throw new Error('Decision unavailable');
        return await startRecordedChild(context.options, actor, value);
      } finally {
        completedAttempts++;
      }
    }
    function requireLeader()
    {
      return Promise.resolve();
    }
    const dispatch = { routes: [], requireLeader, childStart };
    const conversationHistory = conversationHistoryFixture(
      context.options.store, context.options.silo);
    const identity = { issuer: 'https://child.test/', jwks: context.tokens.jwks,
      conversationHistory };
    decision = await startTestDecision(actor, identity, context.options.binding,
      { dispatchOptions: dispatch });
    if (failure === ChildStartFailure.Reply) {
      const fetchOriginal = globalThis.fetch.bind(globalThis);
      async function loseFirstReply(input: string | URL | Request, init?: RequestInit)
      {
        const response = await fetchOriginal(input, init);
        let requestUrl: string;
        if (typeof input === 'string')
          requestUrl = input;
        else if (input instanceof URL)
          requestUrl = input.href;
        else
          requestUrl = input.url;
        if (requestUrl.endsWith('/child-start') && attempts === 1) {
          lostReply = true;
          throw new Error('Lost HTTP reply');
        }
        return response;
      }
      const request = vi.spyOn(globalThis, 'fetch');
      request.mockImplementation(loseFirstReply);
    }
    function privateSession()
    {
      const session = Promise.withResolvers<void>();
      const closed = session.promise;
      const finish = session.resolve;
      closeSession = finish;
      function rpc(method: string)
      {
        if (method === BridgeCommand.ThreadStart) {
          return Promise.resolve({ thread: { id: threadId, ephemeral: true,
            path: null, environments: [] } });
        }
        if (method === BridgeCommand.TurnStart)
          nativeStarts++;
        return Promise.resolve({ turn: { id: 'native-child' } });
      }
      return Promise.resolve({ rpc, close: finish, closed });
    }
    function credential()
    {
      return { value: 'computer-pass', expiresAt: Date.now() + 60_000 };
    }
    function grant()
    {
      return Promise.resolve();
    }
    function unexpectedRpc(): Promise<never>
    {
      throw new Error('Persistent native process must not run');
    }
    const journal = `${context.directory}/child-retry-journal`;
    const driver = { journal, credential, grant, privateSession, rpc: unexpectedRpc };
    const bridge = computerChannel(driver, server);
    channel = bridge.channel;
    const address = await bridge.listen();
    const connection = { url: `ws://127.0.0.1:${address.port}/bridge`,
      computerId: selected.computerId, assistantId: 'helper', generation: 1,
      bearer: 'computer-pass' };
    link = await connectBridge({ ...context.options, gatewayCommandUrl: decision.commandUrl },
      connection, context.tokens);
    const turn = { type: SessionFrame.Turn, id: saved.firstInputId,
      conversationId: saved.childConversationId, assistantId: 'helper', requesterId: 'alice',
      executionMode: Execution.Restricted, sharingClass: 'shared_only', text: 'Child input',
      token: 'preparing', expiresAt: Date.now() + 60_000 };
    link.socket.send(JSON.stringify(turn));
    function firstAttemptFinished()
    {
      return completedAttempts >= 1 && (failure !== ChildStartFailure.Reply || lostReply);
    }
    await until(firstAttemptFinished, 20_000);
    assert.equal(link.socket.readyState, link.socket.OPEN);
    assert.equal(nativeStarts, 0);
    async function noFailureRecorded()
    {
      const content = await readFile(journal, 'utf8');
      assert.notInclude(content, 'agent.turn_failed');
    }
    await noFailureRecorded();
    if (failure === ChildStartFailure.Capacity) {
      await actor.configure({ scope: AccessCase.Global, dailyCeilingCents: 10_000,
        ceilingCents: 10_000, setBy: 'alice' });
    }
    available = true;
    function nativeTurnStarted()
    {
      return nativeStarts === 1;
    }
    await until(nativeTurnStarted, 15_000);
    assert.equal(link.socket.readyState, link.socket.OPEN);
    assert.isAtLeast(attempts, 2);
    await noFailureRecorded();
    const computerEvents = await history(context.nats.store, 'computer-helper', 'test');
    function startsThisChild(row: typeof computerEvents[number])
    {
      if (row.event.type !== SharedEvent.ComputerStarted)
        return false;
      const parsed = computerTurnStartedDataSchema.safeParse(row.event.data);
      return parsed.success && parsed.data.turnId === saved.firstInputId;
    }
    const starts = computerEvents.filter(startsThisChild);
    assert.lengthOf(starts, 1);
  } finally {
    link?.socket.terminate();
    closeSession?.();
    await channel?.close();
    server.close();
    await decision?.close();
    await context.close();
  }
}

const failures = Object.values(ChildStartFailure);
it.each(failures)(
  'retries a prepared child after %s failure without failing or repeating native work',
  preservesPreparedChild, 60_000);
