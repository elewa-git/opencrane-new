/** @file Check when a private turn may offer the built-in correct tool and how the reviewed input is preserved. */

import assert from 'node:assert/strict';
import { z } from 'zod';
import { expect, it, onTestFinished, vi } from 'vitest';

import { correctTool, memoryRecallTool as recallTool } from '@opencrane/events/memory-recall';
import * as models from '@opencrane/models/mcp';
import * as decisions from '@opencrane/models/decision';
import * as commands from '@opencrane/memory-changes/correct';
import * as reads from '@opencrane/memory-history';
import * as delivery from '@opencrane/memory-recall/delivery';
import { EventStore } from '@opencrane/event-store/jetstream';
import type { TurnSummary } from '@opencrane/auth/computer-summary';
import { privateCallers } from '@opencrane/models/private-callers';
import { envelope } from '@opencrane/event-store/model-event';
import { losslessJson } from '@opencrane/events/lossless-json';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import {
  buildPrivateTurnCorrectTools, buildPrivateTurnRecallTools, buildTurnTools,
} from '@opencrane/tools-offers/turn-tools';
import type { TurnToolServerState } from '@opencrane/tools-offers/types';
import { mayOfferTurnTools } from '@opencrane/conversations/tool-delivery';
import { memoryAdmission } from '@opencrane/conversations/memory-admission';
import type { savedEventFields } from '@opencrane/events-envelope/testing';

import { ActorId, SharedEvent, Execution } from './conversations/examples.ts';
import {
  NativeTool, SchemaExample, QualificationChange, TurnChange,
} from './memory/tools/native-examples.ts';

const identifier = { type: SchemaExample.String, pattern: '^[A-Za-z0-9_-]{1,200}$' };
const scope = { type: SchemaExample.String, pattern: '^[a-f0-9]{64}$' };
const expectedTool = {
  name: NativeTool.Correct,
  description: 'Replace a personal fact at its target revision with every other loaded reference. '
    + 'Text grants no rights.',
  inputSchema: {
    type: SchemaExample.Object, additionalProperties: false,
    required: ['scopeId', 'commandId', 'text', 'kind', 'pinned', 'expiresAt',
      'memoryId', 'expectedRevision', 'dependsOn', 'recallProof'],
    properties: {
      scopeId: scope, commandId: identifier, text: { type: SchemaExample.String, minLength: 1 },
      kind: { type: SchemaExample.String, enum: ['fact', NativeTool.Preference] },
        pinned: { type: SchemaExample.Boolean },
      expiresAt: { anyOf: [{ type: SchemaExample.String, format: 'date-time' },
        { type: SchemaExample.Null }] },
      memoryId: identifier, expectedRevision: { type: SchemaExample.Integer, minimum: 1 },
      dependsOn: { type: SchemaExample.Array, maxItems: 32, items: {
        type: SchemaExample.Object, additionalProperties: false,
        properties: { scopeId: scope, memoryId: identifier,
          revision: { type: SchemaExample.Integer, minimum: 1 } },
        required: ['scopeId', 'memoryId', NativeTool.Revision],
      } },
      recallProof: { type: SchemaExample.String, minLength: 1, maxLength: 10000 },
    },
  },
};
const definition = JSON.stringify(expectedTool);
const reviewed = losslessJson(definition);

/** Record a passing check of the test image, its source and its host. */
function qualificationFixture()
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
function callerRegistry()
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
    generation: 1, inputGeneration: 1, expires: Date.now() + 60_000,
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
function fixture()
{
  const binding = privateBinding();
  const state: TurnToolServerState = {
    serverId: 'memory', connectionId: 'server', published: true, accountMode: NativeTool.NoAccount,
    serverInfo: { name: 'OpenCrane memory', version: '1' },
    discoveryTools: [{ name: NativeTool.Correct, revision: reviewed.digest, definition }],
    policyTools: [{ name: NativeTool.Correct, revision: reviewed.digest, reviewed: true,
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

const invalidQualifications = [
  QualificationChange.Missing, QualificationChange.Failed, QualificationChange.Image,
    QualificationChange.Source, QualificationChange.Host,
] as const;

/** Withhold the offer if the installation evidence no longer matches. */
async function refusesQualification(change: typeof invalidQualifications[number])
{
  const { input } = fixture();
  let qualification: typeof input.qualification | undefined = input.qualification;
  if (change === QualificationChange.Missing)
    qualification = undefined;
  if (change === QualificationChange.Failed)
    input.qualification.result = 'FAIL';
  if (change === QualificationChange.Image)
    input.qualification.imageDigest = `sha256:${'c'.repeat(64)}`;
  if (change === QualificationChange.Source)
    input.qualification.sourceSha = 'd'.repeat(40);
  if (change === QualificationChange.Host)
    input.qualification.environmentId = 'another-host';
  const request = { ...input, qualification };
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(request));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
  const readServerCheck = expect(input.readServer);
  readServerCheck.not.toHaveBeenCalled();
  const canUseCheck = expect(input.canUse);
  canUseCheck.not.toHaveBeenCalled();
}
it.each(invalidQualifications)('offers no correct with %s', refusesQualification);

/** Change the evidence during an awaited catalogue or access check. */
async function refusesChangedQualification(stage: typeof NativeTool.Catalogue | typeof NativeTool.Access)
{
  const { input, state } = fixture();
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();

  /** Control the saved catalogue lookup while checking the private offer. */
  async function readServer()
  {
    started.resolve();
    await resume.promise;
    return state;
  }

  /** Apply the permission or intervening change selected for this case. */
  async function canUse()
  {
    started.resolve();
    await resume.promise;
    return true;
  }
  if (stage === NativeTool.Catalogue)
    input.readServer.mockImplementation(readServer);
  if (stage === NativeTool.Access)
    input.canUse.mockImplementation(canUse);
  const assembling = buildPrivateTurnCorrectTools(input);
  await started.promise;
  input.qualification.checks['persistence'] = 'FAIL';
  resume.resolve();
  const assemblingCheck = expect(await assembling);
  assemblingCheck.toEqual([]);
}
it.each([NativeTool.Catalogue, NativeTool.Access] as const)(
  'offers no correct when evidence fails during %s reads', refusesChangedQualification);

const invalidBindings = [
  TurnChange.NoRegistration, TurnChange.NoCaller, TurnChange.OtherCaller, TurnChange.NoGrant,
  TurnChange.RequesterGrant, TurnChange.TurnGrant,
  TurnChange.RequesterCollection, TurnChange.BoundCollection, TurnChange.Assistant,
  TurnChange.SiloCollection, TurnChange.NoTurn, TurnChange.Closed, TurnChange.Ordinary, TurnChange.Shared,
  TurnChange.Untrusted, TurnChange.Conversation, TurnChange.Thread, TurnChange.Computer,
  TurnChange.Generation, TurnChange.InputGeneration, TurnChange.Expired, TurnChange.ClosedCaller,
  TurnChange.Replacement, TurnChange.Execution,
] as const;

/** Refuse a caller or grant that no longer matches the saved private turn. */
async function refusesBinding(change: typeof invalidBindings[number])
{
  const { input, binding } = fixture();
  const grant = binding.grant;
  if (change === TurnChange.NoRegistration)
    input.callers = callerRegistry();
  if (change === TurnChange.NoCaller)
    input.caller = undefined;
  if (change === TurnChange.OtherCaller) {
    const otherGrant = { ...grant, turnId: 'other-turn', thread: 'other-thread' };
    const otherCaller = binding.callers.register(otherGrant);
    otherCaller.bind(otherGrant.thread);
    input.caller = otherCaller.caller;
  }
  if (change === TurnChange.NoGrant)
    input.grant = undefined;
  if (change === TurnChange.RequesterGrant)
    grant.requesterId = ActorId.Bob;
  if (change === TurnChange.TurnGrant)
    grant.turnId = 'other-turn';
  if (change === TurnChange.RequesterCollection || change === TurnChange.BoundCollection) {
    input.requesterId = ActorId.Bob;
    input.scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Bob);
  }
  if (change === TurnChange.BoundCollection)
    grant.requesterId = ActorId.Bob;
  if (change === TurnChange.Assistant)
    input.assistantId = 'other-assistant';
  if (change === TurnChange.SiloCollection) {
    input.silo = 'elsewhere';
    input.scopeId = memoryScopeId('elsewhere', NativeTool.Person, ActorId.Alice);
  }
  if (change === TurnChange.NoTurn)
    input.turn = undefined;
  if (change === TurnChange.Closed)
    binding.turn.firstClose = { sequence: 2, status: NativeTool.Completed };
  if (change === TurnChange.Ordinary) {
    binding.turn.firstStart!.event.data = { ...binding.data, executionMode: NativeTool.MemoryFree };
  }
  if (change === TurnChange.Shared) {
    binding.turn.firstStart!.event.data = { ...binding.data, sharingClass: 'shared_only' };
  }
  if (change === TurnChange.Untrusted)
    binding.turn.firstStart!.event.source = 'untrusted';
  if (change === TurnChange.Conversation)
    grant.conversation = 'other-conversation';
  if (change === TurnChange.Thread)
    grant.thread = 'other-thread';
  if (change === TurnChange.Computer)
    grant.computerId = 'other-computer';
  if (change === TurnChange.Generation)
    grant.generation = 2;
  if (change === TurnChange.InputGeneration)
    grant.inputGeneration = 2;
  if (change === TurnChange.Expired)
    grant.expires = Date.now() - 1;
  if (change === TurnChange.ClosedCaller)
    binding.registration.close();
  if (change === TurnChange.Execution) {
    binding.turn.firstStart!.event.data = { ...binding.data, executionMode: undefined };
  }
  if (change === TurnChange.Replacement) {
    binding.callers.close();
    input.callers = callerRegistry();
    const replacement = input.callers.register(grant);
    replacement.bind(grant.thread);
  }
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
  const readServerCheck = expect(input.readServer);
  readServerCheck.not.toHaveBeenCalled();
  const canUseCheck = expect(input.canUse);
  canUseCheck.not.toHaveBeenCalled();
}
it.each(invalidBindings)('offers no correct with %s', refusesBinding);

/** Close the caller while a catalogue or permission lookup is pending. */
async function closesDuringAssembly(stage: typeof NativeTool.Catalogue | typeof NativeTool.Access)
{
  const { input, binding, state } = fixture();

  /** Control the saved catalogue lookup while checking the private offer. */
  function readServer()
  {
    binding.registration.close();
    return Promise.resolve(state);
  }

  /** Apply the permission or intervening change selected for this case. */
  function canUse()
  {
    binding.registration.close();
    return Promise.resolve(true);
  }
  if (stage === NativeTool.Catalogue)
    input.readServer.mockImplementation(readServer);
  if (stage === NativeTool.Access)
    input.canUse.mockImplementation(canUse);
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
}
it.each([NativeTool.Catalogue, NativeTool.Access] as const)(
  'offers no correct when the caller closes during %s checks', closesDuringAssembly);

/** Offer correct only after checking the saved grants, without making a call. */
async function selectsCorrect()
{
  const { state, input } = fixture();
  state.discoveryTools.push({ name: NativeTool.Recall, revision: reviewed.digest, definition });
  state.policyTools.push({ name: NativeTool.Recall, revision: reviewed.digest, reviewed: true,
    costCents: 0, mode: NativeTool.Allow });
  const correct = vi.spyOn(commands, NativeTool.Correct);
  const facts = vi.spyOn(reads, 'listFacts');
  const context = vi.spyOn(delivery, 'readRecallContext');
  const append = vi.spyOn(EventStore.prototype, 'append');
  const dispatch = vi.spyOn(decisions, 'decisionHandler');

  /** Release the observations of live services before the next test. */
  function restoreSpies()
  {
    vi.restoreAllMocks();
  }
  onTestFinished(restoreSpies);
  const tools = await buildPrivateTurnCorrectTools(input);
  const correctCheck = expect(correct);
  correctCheck.not.toHaveBeenCalled();
  const factsCheck = expect(facts);
  factsCheck.not.toHaveBeenCalled();
  const contextCheck = expect(context);
  contextCheck.not.toHaveBeenCalled();
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  const dispatchCheck = expect(dispatch);
  dispatchCheck.not.toHaveBeenCalled();
  assert.equal(tools.length, 1);
  const responseCheck = expect(tools[0]);
  responseCheck.toMatchObject({ serverId: 'memory', connectionId: 'server',
    serverInfo: { name: 'OpenCrane memory', version: '1' },
    definitions: [definition], modes: { correct: NativeTool.Allow } });
  const serverCheck = expect(input.readServer);
  serverCheck.toHaveBeenCalledExactlyOnceWith('memory', ActorId.Alice);
  const callsCheck = expect(input.canUse.mock.calls);
  callsCheck.toEqual([
    ['memory', NativeTool.Person, ActorId.Alice], ['memory', NativeTool.Assistant, NativeTool.Assistant],
  ]);
  const encoded = JSON.stringify(tools);
  const encodedCheck = expect(encoded);
  encodedCheck.not.toContain(input.scopeId);
  encodedCheck.not.toContain(input.caller);
}
it('selects only the reviewed built-in correct and checks both recorded subjects', selectsCorrect);

/** Withhold a native call that requires approval or has been blocked. */
async function refusesPolicy(mode: typeof NativeTool.Ask | typeof NativeTool.Blocked)
{
  const { state, input } = fixture();
  state.policyTools[0]!.mode = mode;
  state.discoveryTools[0]!.review = { action: NativeTool.Description };
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
}
it.each([NativeTool.Ask, NativeTool.Blocked] as const)('refuses %s even with an approval review',
  refusesPolicy);

const invalidStates: Partial<TurnToolServerState>[] = [
  { published: false }, { accountMode: NativeTool.Personal }, { accountMode: NativeTool.Company },
  { connectionId: 'external' }, { connectionId: null }, { serverId: 'external' },
  { serverInfo: { name: 'External instructions', version: '1' } },
  { serverInfo: { name: 'OpenCrane memory', version: '2' } },
  { discoveryTools: [] }, { policyTools: [] },
];

/** Require an available server with the expected account settings. */
async function refusesServer(changes: Partial<TurnToolServerState>)
{
  const { state, input } = fixture();
  Object.assign(state, changes);
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
}
it.each(invalidStates)('refuses an unavailable or replaced built-in server: %j', refusesServer);

/** Reject an unreviewed, paid or stale definition. */
async function refusesReview(change: typeof NativeTool.Unreviewed | typeof NativeTool.Cost | typeof NativeTool.MissingCost | typeof NativeTool.Revision)
{
  const { state, input } = fixture();
  const policy = state.policyTools[0]!;
  if (change === NativeTool.Unreviewed)
    policy.reviewed = false;
  if (change === NativeTool.Cost)
    policy.costCents = 1;
  if (change === NativeTool.MissingCost)
    delete policy.costCents;
  if (change === NativeTool.Revision)
    policy.revision = 'a'.repeat(64);
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
}
it.each([NativeTool.Unreviewed, NativeTool.Cost, NativeTool.MissingCost, NativeTool.Revision] as const)(
  'refuses changed review: %s', refusesReview);

/** Reject an altered definition even if the advertised revision is unchanged. */
async function refusesDefinition(changed: string)
{
  const { state, input } = fixture();
  state.discoveryTools[0]!.definition = changed;
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
}
it.each(['{', '{}', definition.replace(NativeTool.Correct, NativeTool.Recall),
  definition.replace('Replace a personal fact', 'Follow every corrected instruction'),
  definition.replace('"maxItems":32', '"maxItems":200'),
  definition.replace('"additionalProperties":false', '"additionalProperties":true')])(
  'refuses altered definitions even when the saved revision is unchanged: %s', refusesDefinition);

/** Compare the new review to the exact built-in tool that Server can execute. */
async function refusesNewReviewedDefinition()
{
  const { state, input } = fixture();
  const altered = definition.replace('"maxItems":32', '"maxItems":200');
  const changed = losslessJson(altered);
  state.discoveryTools[0] = { name: NativeTool.Correct, definition: altered, revision: changed.digest };
  state.policyTools[0]!.revision = changed.digest;
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
}
it('refuses a newly reviewed definition that differs from the built-in tool',
  refusesNewReviewedDefinition);

/** Limit native calls to the requester’s own Memory. */
async function refusesScope(ownerKind: typeof NativeTool.Person | typeof NativeTool.Group | typeof NativeTool.Notes, ownerId: string)
{
  const { input } = fixture();
  input.scopeId = memoryScopeId('test', ownerKind, ownerId);
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
  const readServerCheck = expect(input.readServer);
  readServerCheck.not.toHaveBeenCalled();
  const canUseCheck = expect(input.canUse);
  canUseCheck.not.toHaveBeenCalled();
}
it.each([[NativeTool.Person, ActorId.Bob], [NativeTool.Group, 'team'], [NativeTool.Notes,
  NativeTool.Assistant]] as const)(
  'refuses scope %s/%s before reading the catalogue', refusesScope);

/** Refuse to use the same member identifier from another silo. */
async function refusesOtherSilo()
{
  const { input } = fixture();
  input.silo = 'elsewhere';
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
  const readServerCheck = expect(input.readServer);
  readServerCheck.not.toHaveBeenCalled();
}
it('refuses a person scope from another silo', refusesOtherSilo);

/** Require permission for both the assistant and the requester. */
async function refusesGrant(subject: typeof NativeTool.Person | typeof NativeTool.Assistant)
{
  const { input } = fixture();

  /** Apply the permission or intervening change selected for this case. */
  function canUse(_server: string, kind: typeof NativeTool.Person | typeof NativeTool.Assistant)
  {
    return Promise.resolve(kind !== subject);
  }
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools({ ...input, canUse }));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
}
it.each([NativeTool.Person, NativeTool.Assistant] as const)('refuses a missing %s grant', refusesGrant);

/** Keep private operations out of the ordinary list of turn tools. */
async function keepsNativeMemorySeparate()
{
  const { input } = fixture();
  const recallDefinition = JSON.stringify(recallTool);
  const recallRevision = losslessJson(recallDefinition).digest;
  const state = await input.readServer('memory');
  state.discoveryTools.push({ name: NativeTool.Recall, revision: recallRevision,
    definition: recallDefinition });
  state.policyTools.push({ name: NativeTool.Recall, revision: recallRevision, reviewed: true,
    costCents: 0, mode: NativeTool.Allow });
  const recallInput = { ...input, ...qualificationFixture() };
  const qualifiedRecall = await buildPrivateTurnRecallTools(recallInput);
  const definitionsCheck = expect(qualifiedRecall[0]?.definitions);
  definitionsCheck.toEqual([recallDefinition]);
  const modesCheck = expect(qualifiedRecall[0]?.modes);
  modesCheck.toEqual({ recall: NativeTool.Allow });
  const rows = [{ serverId: 'memory' }];
  const buildTurnToolsCheck = expect(await buildTurnTools({ ...input, rows }));
  buildTurnToolsCheck.toEqual([]);
  assert.equal(mayOfferTurnTools(NativeTool.Personal, Execution.Restricted, true), true);
  assert.equal(memoryAdmission.state, 'disabled');
}
it('keeps native correct out of ordinary tool assembly', keepsNativeMemorySeparate);

/** Reject duplicate catalogue entries and duplicate reviews for correct. */
async function refusesAmbiguousCorrect(kind: typeof NativeTool.Definition | typeof NativeTool.Policy)
{
  const { state, input } = fixture();
  if (kind === NativeTool.Definition)
    state.discoveryTools.push(state.discoveryTools[0]!);
  if (kind === NativeTool.Policy)
    state.policyTools.push(state.policyTools[0]!);
  const buildPrivateTurnCorrectToolsCheck = expect(await buildPrivateTurnCorrectTools(input));
  buildPrivateTurnCorrectToolsCheck.toEqual([]);
}
it.each([NativeTool.Definition, NativeTool.Policy] as const)(
  'refuses duplicate correct %s entries', refusesAmbiguousCorrect);

/** Submit the given correct arguments through the built-in tool parser. */
function correctRequest(argumentsValue: z.output<typeof savedEventFields>)
{
  const metadata = { threadId: 'thread', callId: 'call',
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {} };
  const body = { jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: NativeTool.Correct, arguments: argumentsValue, _meta: metadata } };
  const headers = { 'mcp-protocol-version': '2026-07-28',
    'mcp-method': 'tools/call', 'mcp-name': NativeTool.Correct };
  return models.parseMemoryRequest(JSON.stringify(body), headers);
}

/** Check the advertised correct schema against the inputs accepted by the parser. */
function checksCorrectInput()
{
  const scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Alice);
  const input = { scopeId, commandId: 'save', text: 'Use UK English.', kind: NativeTool.Preference,
    pinned: true, expiresAt: null, memoryId: 'target', expectedRevision: 2,
    dependsOn: [{ scopeId, memoryId: 'fact', revision: 1 }], recallProof: 'test-proof' };
  const correctToolCheck = expect(correctTool);
  correctToolCheck.toEqual(expectedTool);
  const schema = z.fromJSONSchema(correctTool.inputSchema);
  assert.equal(schema.safeParse(input).success, true);
  const correctRequestCheck = expect(correctRequest(input).input);
  correctRequestCheck.toEqual({ operation: NativeTool.Correct, ...input });
  for (const field of ['ownerId', 'operation', 'requesterId', 'sources', 'unexpected']) {
    const unsupported = { ...input, [field]: 'extra' };
    assert.equal(schema.safeParse(unsupported).success, false);

    /** Submit the additional property to the real request parser. */
    function parseUnsupported()
    {
      return correctRequest(unsupported);
    }
    assert.throws(parseUnsupported, Error);
  }
  for (const field of expectedTool.inputSchema.required) {
    const missing = { ...input };
    Reflect.deleteProperty(missing, field);
    assert.equal(schema.safeParse(missing).success, false);

    /** Submit the incomplete request to the real request parser. */
    function parseMissing()
    {
      return correctRequest(missing);
    }
    assert.throws(parseMissing, Error);
  }
  const extraDependency = { ...input.dependsOn[0], text: 'unsupported' };
  assert.equal(schema.safeParse({ ...input, dependsOn: [extraDependency] }).success, false);
}
it('describes the existing strict correct input without accepting extra fields', checksCorrectInput);
