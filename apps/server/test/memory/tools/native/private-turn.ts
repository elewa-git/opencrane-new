/** @file Bind each Memory tool offer to a new private turn and a locally reviewed definition. */

import { onTestFinished, vi } from 'vitest';

import type { TurnSummary } from '@opencrane/auth-computers/models/computer-summary';
import { losslessJson } from '@opencrane/events-json';
import { envelope } from '@opencrane/event-store/model-event';
import { privateCallers } from '@opencrane/computers-private-callers';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import type { buildPrivateTurnRecallTools } from '@opencrane/tools-offers/turn-tools';
import type { TurnToolServerState } from '@opencrane/tools-offers/types';

import { ActorId, SharedEvent, Execution } from '../../../conversations/examples.ts';
import { NativeTool } from '../native-examples.ts';

const grantLifetimeMs = 60_000;

/** Only these four native tools can act on the requester’s private Memory. */
type PrivateToolName =
  | typeof NativeTool.Correct
  | typeof NativeTool.Forget
  | typeof NativeTool.Recall
  | typeof NativeTool.Remember;

/** Record a passing check of the test image, its source and its host. */
export function qualificationFixture()
{
  const runtime = {
    sourceSha: 'a'.repeat(40), imageDigest: `sha256:${'b'.repeat(64)}`,
    environmentId: 'disposable-test-host',
  };
  const checks: Record<string, string> = {
    privateTurns: 'PASS', nativeRecall: 'PASS', requesterIsolation: 'PASS',
    sessionIsolation: 'PASS', invalidation: 'PASS', unrelatedActivity: 'PASS',
    stopReconnect: 'PASS', replacementReload: 'PASS', persistence: 'PASS',
  };
  const qualification = { ...runtime, result: 'PASS', checks };
  return { runtime, qualification };
}

/** Release the registered private callers at the end of each case. */
export function callerRegistry()
{
  /** A dropped caller has no external proxy to close in this test. */
  function dropped()
  {
    // The registry is local to this test.
  }
  const callers = privateCallers(dropped);
  onTestFinished(callers.close);
  return callers;
}

/** Match the exact turn, grant and caller fields accepted by the private offer builder. */
type PrivateOffer = Parameters<typeof buildPrivateTurnRecallTools>[0];
/** Let each case change the selected identity without hiding a missing grant behind a cast. */
type TurnIdentity = Pick<PrivateOffer, 'requesterId' | 'assistantId' | 'turn' | 'grant' | 'caller'>;

/** Bind the registered caller to a specific requester, Computer, thread and recorded turn. */
function privateBinding()
{
  const callers = callerRegistry();
  const grant: NonNullable<PrivateOffer['grant']> = {
    silo: 'test', requesterId: ActorId.Alice, assistantId: NativeTool.Assistant, computerId: 'computer',
    conversation: 'conversation', turnId: 'turn', thread: 'thread',
    generation: 1, inputGeneration: 1, expires: Date.now() + grantLifetimeMs,
  };
  const registration = callers.register(grant);
  registration.bind(grant.thread);
  const data = {
    conversationId: 'conversation', turnId: 'turn', threadId: 'thread',
    requesterId: ActorId.Alice, assistantId: NativeTool.Assistant, computerId: 'computer',
    task: 'chat_turn', executionMode: Execution.Restricted,
  };
  const event = envelope('test', 'computer-assistant', SharedEvent.ComputerStarted, data);
  event.source = 'opencrane-server';
  const turn: TurnSummary = {
    hasStart: true, firstStart: { sequence: 1, event }, firstClose: undefined,
  };
  return { callers, registration, grant, data, turn };
}

/** Offer only the tool whose exact definition and review this test has saved. */
function privateTurn(name: PrivateToolName, definition: string, revision: string)
{
  const binding = privateBinding();
  const state: TurnToolServerState = {
    serverId: 'memory', connectionId: 'server', published: true, accountMode: NativeTool.NoAccount,
    serverInfo: { name: 'OpenCrane memory', version: '1' },
    discoveryTools: [{ name, revision, definition }],
    policyTools: [{ name, revision, reviewed: true,
      costCents: 0, mode: NativeTool.Allow }],
  };

  /** Return the saved catalogue without contacting a tool server. */
  function read(_serverId: string)
  {
    return Promise.resolve(state);
  }

  /** Grant the requester and assistant access unless a test changes the answer. */
  function allow(_serverId: string, _kind: typeof NativeTool.Person | typeof NativeTool.Assistant,
    _subject: string)
  {
    return Promise.resolve(true);
  }
  const identity: TurnIdentity = {
    requesterId: ActorId.Alice,
    assistantId: NativeTool.Assistant,
    turn: binding.turn,
    grant: binding.grant,
    caller: binding.registration.caller,
  };
  const input = {
    ...qualificationFixture(),
    ...identity,
    silo: 'test', scopeId: memoryScopeId('test', NativeTool.Person, ActorId.Alice),
    baseMessageBytes: 100,
    readServer: vi.fn(read), canUse: vi.fn(allow),
    callers: binding.callers,
  };
  return { state, input, binding };
}

/** Keep each suite's independent wire example and builder together across fresh private turns. */
export function privateOffer(
  name: PrivateToolName,
  definition: string,
  build: typeof buildPrivateTurnRecallTools,
)
{
  const reviewed = losslessJson(definition);

  /** Bind a new caller for each case so no earlier change survives. */
  function fixture()
  {
    return privateTurn(name, definition, reviewed.digest);
  }

  return { name, definition, reviewed, build, fixture };
}
