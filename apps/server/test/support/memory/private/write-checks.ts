/** @file Check that offering a private Memory write requires current evidence and runs no command. */
import assert from 'node:assert/strict';

import { expect, it, onTestFinished, vi } from 'vitest';
import type { z } from 'zod';

import { memoryAdmission } from '@opencrane/conversations/memory-admission';
import { mayOfferTurnTools } from '@opencrane/conversations/tool-delivery';
import { EventStore } from '@opencrane/event-store/jetstream';
import { memoryRecallTool } from '@opencrane/events/memory-recall';
import type { savedEventFields } from '@opencrane/events-envelope/testing';
import { losslessJson } from '@opencrane/events-json';
import * as reads from '@opencrane/memory-history';
import * as delivery from '@opencrane/memory-recall/delivery';
import * as decisions from '@opencrane/models/decision';
import { parseMemoryRequest } from '@opencrane/models/mcp';
import { buildPrivateTurnRecallTools, buildTurnTools } from '@opencrane/tools-offers/turn-tools';

import { ActorId, Execution } from '../../../conversations/examples.ts';
import { MemoryServer } from '../../../memory/mcp/examples.ts';
import { NativeTool, QualificationChange } from '../../../memory/tools/native-examples.ts';
import { qualificationFixture, type privateOffer } from '../../../memory/tools/native/private-turn.ts';

type Offer = ReturnType<typeof privateOffer>;
type WriteTool = Exclude<Offer['name'], typeof NativeTool.Recall>;
type Input = ReturnType<Offer['fixture']>['input'];

const invalidQualifications = [
  QualificationChange.Missing, QualificationChange.Failed, QualificationChange.Image,
  QualificationChange.Source, QualificationChange.Host,
] as const;
const stages = [NativeTool.Catalogue, NativeTool.Access] as const;
type Change = typeof invalidQualifications[number];
type Stage = typeof stages[number];

/** Replace the identity in the evidence while leaving the running installation unchanged. */
function changeInstallation(input: Input, change: Change)
{
  if (change === QualificationChange.Image)
    input.qualification.imageDigest = `sha256:${'c'.repeat(64)}`;
  if (change === QualificationChange.Source)
    input.qualification.sourceSha = 'd'.repeat(40);
  if (change === QualificationChange.Host)
    input.qualification.environmentId = 'another-host';
}

/** Allow a test to withdraw the evidence after the selected lookup has started. */
async function withdrawDuringLookup(offer: Offer, stage: Stage, change: Change)
{
  const { input, state } = offer.fixture();
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();

  /** Delay the saved catalogue until the evidence has changed. */
  async function readServer()
  {
    started.resolve();
    await resume.promise;
    return state;
  }

  /** Delay the permission answer until the evidence has changed. */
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
  const assembling = offer.build(input);
  await started.promise;
  if (change === QualificationChange.Missing)
    Reflect.deleteProperty(input, NativeTool.Qualification);
  if (change === QualificationChange.Failed)
    input.qualification.checks['persistence'] = 'FAIL';
  changeInstallation(input, change);
  resume.resolve();
  const result = await assembling;
  const offerCheck = expect(result);
  offerCheck.toEqual([]);
}

/** Reject stale evidence both before a write offer and during a pending lookup. */
export function checkWriteEvidence(offer: Offer)
{
  /** Reject the request before a catalogue or grant read when evidence is already invalid. */
  async function refusesQualification(change: Change)
  {
    const { input } = offer.fixture();
    let qualification: typeof input.qualification | undefined = input.qualification;
    if (change === QualificationChange.Missing)
      qualification = undefined;
    if (change === QualificationChange.Failed)
      input.qualification.result = 'FAIL';
    changeInstallation(input, change);
    const request = { ...input, qualification };
    const result = await offer.build(request);
    const offerCheck = expect(result);
    offerCheck.toEqual([]);
    const serverCheck = expect(input.readServer);
    serverCheck.not.toHaveBeenCalled();
    const accessCheck = expect(input.canUse);
    accessCheck.not.toHaveBeenCalled();
  }

  /** Repeat the same late persistence failure for both pending reads. */
  function failsDuringLookup(stage: Stage)
  {
    return withdrawDuringLookup(offer, stage, QualificationChange.Failed);
  }

  /** Test every late evidence change before offering deletion. */
  function changesDuringLookup(stage: Stage, change: Change)
  {
    return withdrawDuringLookup(offer, stage, change);
  }

  it.each(invalidQualifications)(`offers no ${offer.name} with %s`, refusesQualification);
  if (offer.name === NativeTool.Forget)
  {
    const changes: [Stage, Change][] = [];
    for (const stage of stages)
    {
      for (const change of invalidQualifications)
        changes.push([stage, change]);
    }
    it.each(changes)('offers no forget after %s waits with %s', changesDuringLookup);
    return;
  }
  it.each(stages)(`offers no ${offer.name} when evidence fails during %s reads`, failsDuringLookup);
}

/** Restore the suite's command spy and all shared observations after this case. */
function restoreSpies()
{
  vi.restoreAllMocks();
}

/** Verify the tool selection and check that neither Memory reads nor event writes ran. */
export async function verifyWriteOffer(offer: Offer)
{
  onTestFinished(restoreSpies);
  const { input, state } = offer.fixture();
  const revision = offer.reviewed.digest;
  const extra = { name: NativeTool.Recall, revision, definition: offer.definition };
  const policy = { name: NativeTool.Recall, revision, reviewed: true,
    costCents: 0, mode: NativeTool.Allow };
  state.discoveryTools.push(extra);
  state.policyTools.push(policy);

  const facts = vi.spyOn(reads, 'listFacts');
  const context = vi.spyOn(delivery, 'readRecallContext');
  const append = vi.spyOn(EventStore.prototype, 'append');
  const dispatch = vi.spyOn(decisions, 'decisionHandler');
  const tools = await offer.build(input);
  const factsCheck = expect(facts);
  factsCheck.not.toHaveBeenCalled();
  const contextCheck = expect(context);
  contextCheck.not.toHaveBeenCalled();
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  const dispatchCheck = expect(dispatch);
  dispatchCheck.not.toHaveBeenCalled();
  assert.equal(tools.length, 1);

  const expected = {
    serverId: 'memory', connectionId: 'server',
    serverInfo: { name: 'OpenCrane memory', version: '1' },
    definitions: [offer.definition], modes: { [offer.name]: NativeTool.Allow },
  };
  const grants = [
    ['memory', NativeTool.Person, ActorId.Alice],
    ['memory', NativeTool.Assistant, NativeTool.Assistant],
  ];
  const responseCheck = expect(tools[0]);
  responseCheck.toMatchObject(expected);
  const serverCheck = expect(input.readServer);
  serverCheck.toHaveBeenCalledExactlyOnceWith('memory', ActorId.Alice);
  const grantsCheck = expect(input.canUse.mock.calls);
  grantsCheck.toEqual(grants);
  const encoded = JSON.stringify(tools);
  const encodedCheck = expect(encoded);
  encodedCheck.not.toContain(input.scopeId);
  encodedCheck.not.toContain(input.caller);
}

/** Confirm that a qualified Recall offer cannot enable a write in ordinary tool assembly. */
export function checkWriteIsolation(offer: Offer)
{
  /** Add a real Recall definition without changing the reviewed write tool. */
  async function keepsNativeMemorySeparate()
  {
    const { input } = offer.fixture();
    const definition = JSON.stringify(memoryRecallTool);
    const revision = losslessJson(definition).digest;
    const state = await input.readServer('memory');
    const recall = { name: NativeTool.Recall, revision, definition };
    const review = { name: NativeTool.Recall, revision, reviewed: true,
      costCents: 0, mode: NativeTool.Allow };
    state.discoveryTools.push(recall);
    state.policyTools.push(review);
    const recallInput = { ...input, ...qualificationFixture() };
    const qualifiedRecall = await buildPrivateTurnRecallTools(recallInput);
    const definitionsCheck = expect(qualifiedRecall[0]?.definitions);
    definitionsCheck.toEqual([definition]);
    const modesCheck = expect(qualifiedRecall[0]?.modes);
    modesCheck.toEqual({ recall: NativeTool.Allow });
    const rows = [{ serverId: 'memory' }];
    const request = { ...input, rows };
    const tools = await buildTurnTools(request);
    const toolsCheck = expect(tools);
    toolsCheck.toEqual([]);
    assert.equal(mayOfferTurnTools(NativeTool.Personal, Execution.Restricted, true), true);
    assert.equal(memoryAdmission.state, 'disabled');
  }

  it(`keeps native ${offer.name} out of ordinary tool assembly`, keepsNativeMemorySeparate);
}

/** Send the suite's independent arguments to the real parser without running the command. */
export function parseWrite(name: WriteTool, args: z.output<typeof savedEventFields>)
{
  const method = 'tools/call';
  const metadata = {
    threadId: 'thread', callId: 'call',
    'io.modelcontextprotocol/protocolVersion': MemoryServer.Protocol,
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const body = {
    jsonrpc: '2.0', id: 1, method,
    params: { name, arguments: args, _meta: metadata },
  };
  const headers = {
    'mcp-protocol-version': MemoryServer.Protocol, 'mcp-method': method, 'mcp-name': name,
  };
  return parseMemoryRequest(JSON.stringify(body), headers);
}
