/** @file Supply a test turn and its reviewed Memory catalogue without enabling semantic Recall. */

import type { TurnSummary } from '@opencrane/auth-computers/models/computer-summary';
import type { privateCallers } from '@opencrane/computers-private-callers';
import { envelope } from '@opencrane/event-store/model-event';
import { sha256Hex } from '@opencrane/events-digest';
import { losslessJson } from '@opencrane/events-json';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import {
  buildPrivateTurnRecallTools, buildPrivateTurnRememberTools,
  buildPrivateTurnCorrectTools, buildPrivateTurnForgetTools, buildPrivateTurnMemoryTools,
} from '@opencrane/tools-offers/turn-tools';
import type { TurnToolServerState } from '@opencrane/tools-offers/types';
import {
  memoryRecallTool as recallTool, rememberTool, correctTool, forgetTool,
} from '@opencrane/events-memory-catalogue';

/** Choose one reviewed Memory operation or the full offer used in a private turn test. */
export const MemoryExample = {
  /** Read exact matches for previously saved facts. */
  Recall: 'recall',
  /** Save a new fact for the requester. */
  Remember: 'remember',
  /** Correct a fact at a known revision. */
  Correct: 'correct',
  /** Remove a fact at a known revision. */
  Forget: 'forget',
  /** Exercise all four definitions in discovery order. */
  All: 'all',
} as const;

type Selection = (typeof MemoryExample)[keyof typeof MemoryExample];
type RecallInput = Parameters<typeof buildPrivateTurnRecallTools>[0];
type Subject = Parameters<RecallInput['canUse']>[1];
const serverId = 'memory';
const serverDetails = { name: 'OpenCrane memory', version: '1' };
const passedCheck = 'PASS';
const privateTask = 'chat_turn';
const turnStarted = 'computer.turn_started';
const serverSource = 'opencrane-server';
const serverKeyPrefixLength = 10;
const connectionId = 'server';
const noAccount = 'none';
const permitted = 'allow';
const restricted = 'restricted';

/** Use each definition's name for the full catalogue and the requested name for a single tool. */
function selectedDefinitions(name: Selection)
{
  const tools = [recallTool, rememberTool, correctTool, forgetTool];
  /** Preserve the reviewed field order in each JSON definition. */
  function describe(tool: (typeof tools)[number])
  {
    const toolName = name === MemoryExample.All ? tool.name : name;
    return { name: toolName, definition: JSON.stringify(tool) };
  }
  if (name === MemoryExample.All)
    return tools.map(describe);
  if (name === MemoryExample.Remember)
    return [describe(rememberTool)];
  if (name === MemoryExample.Correct)
    return [describe(correctTool)];
  if (name === MemoryExample.Forget)
    return [describe(forgetTool)];
  return [describe(recallTool)];
}

/** Create fresh, mutable policy rows for each test so a revoked review cannot affect another. */
function reviewedCatalogue(name: Selection): TurnToolServerState
{
  const serverInfo = { ...serverDetails };
  const state: TurnToolServerState = {
    serverId, connectionId, published: true, accountMode: noAccount,
    serverInfo, discoveryTools: [], policyTools: [],
  };
  for (const tool of selectedDefinitions(name)) {
    const definition = tool.definition;
    const revision = losslessJson(definition).digest;
    state.discoveryTools.push({ name: tool.name, definition, revision });
    const review: TurnToolServerState['policyTools'][number] = {
      name: tool.name, revision, reviewed: true, costCents: 0, mode: permitted,
    };
    state.policyTools.push(review);
  }
  return state;
}

/** Use synthetic qualification data only to exercise the disabled preparation contract. */
export async function privateCatalogue(callers: ReturnType<typeof privateCallers>,
  caller: string, grant: RecallInput['grant'],
  name: Selection = MemoryExample.Recall)
{
  if (!grant)
    throw new Error('Missing fixture grant');
  const runtime = { sourceSha: 'a'.repeat(40), imageDigest: `sha256:${'b'.repeat(64)}`,
    environmentId: 'disposable-test-host' };
  const checks = {
    privateTurns: passedCheck, nativeRecall: passedCheck, requesterIsolation: passedCheck,
    sessionIsolation: passedCheck, invalidation: passedCheck, unrelatedActivity: passedCheck,
    stopReconnect: passedCheck, replacementReload: passedCheck, persistence: passedCheck,
  };
  const qualification = { ...runtime, result: passedCheck, checks };
  const data = { conversationId: grant.conversation, turnId: grant.turnId,
    threadId: grant.thread, requesterId: grant.requesterId, assistantId: grant.assistantId,
    computerId: grant.computerId, task: privateTask, executionMode: restricted };
  const event = envelope(grant.silo, `computer-${grant.assistantId}`, turnStarted, data);
  event.source = serverSource;
  const turn: TurnSummary = { hasStart: true, firstStart: { sequence: 1, event },
    firstClose: undefined };
  const state = reviewedCatalogue(name);
  /** Return this test's current review for a new admission check. */
  function readServer(_serverId: string)
  {
    return Promise.resolve(state);
  }
  /** Permit both subjects until a test replaces this check with its refusal. */
  function canUse(_serverId: string, _kind: Subject, _subject: string)
  {
    return Promise.resolve(true);
  }
  const input = { runtime, qualification, silo: grant.silo,
    scopeId: memoryScopeId(grant.silo, 'person', grant.requesterId),
    requesterId: grant.requesterId, assistantId: grant.assistantId, baseMessageBytes: 100,
    readServer, canUse, turn, grant, caller, callers };
  let tools: Awaited<ReturnType<typeof buildPrivateTurnRecallTools>>;
  if (name === MemoryExample.Recall)
    tools = await buildPrivateTurnRecallTools(input);
  else if (name === MemoryExample.Remember)
    tools = await buildPrivateTurnRememberTools(input);
  else if (name === MemoryExample.Correct)
    tools = await buildPrivateTurnCorrectTools(input);
  else if (name === MemoryExample.Forget)
    tools = await buildPrivateTurnForgetTools(input);
  else
    tools = await buildPrivateTurnMemoryTools(input);
  return { tools, input, state };
}

/** Prepare the independent tool list that the Computer expects to discover on this thread. */
export function privateToolOffer(name: Selection)
{
  const definitions: string[] = [];
  const modes: Record<string, typeof permitted> = {};
  for (const tool of selectedDefinitions(name)) {
    definitions.push(tool.definition);
    modes[tool.name] = permitted;
  }
  const digest = sha256Hex(serverId);
  const key = `oc_${digest.slice(0, serverKeyPrefixLength)}`;
  return [{ key, serverId, connectionId,
    serverInfo: { ...serverDetails },
    definitions, modes }];
}
