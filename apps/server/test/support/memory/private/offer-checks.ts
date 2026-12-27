/** @file Check the caller, grants and catalogue required by every private Memory tool. */
import { expect, it } from 'vitest';

import { losslessJson } from '@opencrane/events-json';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import type { TurnToolServerState } from '@opencrane/tools-offers/types';

import { ActorId } from '../../../conversations/examples.ts';
import { NativeTool, TurnChange } from '../../../memory/tools/native-examples.ts';
import { callerRegistry, type privateOffer } from '../../../memory/tools/native/private-turn.ts';

type Offer = ReturnType<typeof privateOffer>;
type Fixture = ReturnType<Offer['fixture']>;
type Change = typeof TurnChange[keyof typeof TurnChange];

const invalidBindings = [
  TurnChange.NoRegistration, TurnChange.NoCaller, TurnChange.OtherCaller, TurnChange.NoGrant,
  TurnChange.RequesterGrant, TurnChange.TurnGrant,
  TurnChange.RequesterCollection, TurnChange.BoundCollection, TurnChange.Assistant,
  TurnChange.SiloCollection, TurnChange.NoTurn, TurnChange.Closed, TurnChange.Ordinary,
  TurnChange.Shared, TurnChange.Untrusted, TurnChange.Conversation, TurnChange.Thread,
  TurnChange.Computer, TurnChange.Generation, TurnChange.InputGeneration, TurnChange.Expired,
  TurnChange.ClosedCaller,
] as const;

const writeBindings = [...invalidBindings, TurnChange.Replacement, TurnChange.Execution] as const;
const stages = [NativeTool.Catalogue, NativeTool.Access] as const;

/** A refusal must return a successful empty offer, never a thrown error or a partial list. */
async function expectNoOffer(offer: Offer, input: Parameters<Offer['build']>[0])
{
  const result = await offer.build(input);
  const tools = expect(result);
  tools.toEqual([]);
}

/** Remove the registered caller or replace it without reauthorising the original turn. */
function changeCaller({ input, binding }: Fixture, change: Change)
{
  if (change === TurnChange.NoRegistration)
    input.callers = callerRegistry();
  if (change === TurnChange.NoCaller)
    input.caller = undefined;
  if (change === TurnChange.OtherCaller)
  {
    const otherGrant = { ...binding.grant, turnId: 'other-turn', thread: 'other-thread' };
    const otherCaller = binding.callers.register(otherGrant);
    otherCaller.bind(otherGrant.thread);
    input.caller = otherCaller.caller;
  }
  if (change === TurnChange.ClosedCaller)
    binding.registration.close();
  if (change === TurnChange.Replacement)
  {
    binding.callers.close();
    input.callers = callerRegistry();
    const replacement = input.callers.register(binding.grant);
    replacement.bind(binding.grant.thread);
  }
}

/** Change which person, assistant or silo the registered grant would authorise. */
function changeOwner({ input, binding }: Fixture, change: Change)
{
  if (change === TurnChange.RequesterCollection || change === TurnChange.BoundCollection)
  {
    input.requesterId = ActorId.Bob;
    input.scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Bob);
  }
  if (change === TurnChange.BoundCollection || change === TurnChange.RequesterGrant)
    binding.grant.requesterId = ActorId.Bob;
  if (change === TurnChange.Assistant)
    input.assistantId = 'other-assistant';
  if (change === TurnChange.SiloCollection)
  {
    input.silo = 'elsewhere';
    input.scopeId = memoryScopeId('elsewhere', NativeTool.Person, ActorId.Alice);
  }
}

/** Remove, expire or redirect the grant without changing the recorded turn. */
function changeGrant({ input, binding }: Fixture, change: Change)
{
  const grant = binding.grant;
  if (change === TurnChange.NoGrant)
    input.grant = undefined;
  if (change === TurnChange.TurnGrant)
    grant.turnId = 'other-turn';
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
}

/** Withdraw the trusted record of an active private turn. */
function changeTurn({ input, binding }: Fixture, change: Change)
{
  if (change === TurnChange.NoTurn)
    input.turn = undefined;
  if (change === TurnChange.Closed)
    binding.turn.firstClose = { sequence: 2, status: NativeTool.Completed };
  const start = binding.turn.firstStart!.event;
  if (change === TurnChange.Ordinary)
    start.data = { ...binding.data, executionMode: NativeTool.MemoryFree };
  if (change === TurnChange.Shared)
    start.data = { ...binding.data, sharingClass: 'shared_only' };
  if (change === TurnChange.Untrusted)
    start.source = 'untrusted';
  if (change === TurnChange.Execution)
    start.data = { ...binding.data, executionMode: undefined };
}

/** Refuse a mismatched turn before reading the catalogue and recheck a caller after each wait. */
export function checkTurnBindings(offer: Offer)
{
  const cases = offer.name === NativeTool.Recall ? invalidBindings : writeBindings;

  /** Change just the selected part of a fresh grant, caller or turn. */
  async function refusesBinding(change: Change)
  {
    const sample = offer.fixture();
    changeCaller(sample, change);
    changeOwner(sample, change);
    changeGrant(sample, change);
    changeTurn(sample, change);
    const { input } = sample;
    await expectNoOffer(offer, input);
    const serverCheck = expect(input.readServer);
    serverCheck.not.toHaveBeenCalled();
    const accessCheck = expect(input.canUse);
    accessCheck.not.toHaveBeenCalled();
  }

  /** Close the caller while the selected lookup is pending. */
  async function closesDuringAssembly(stage: typeof stages[number])
  {
    const { input, binding, state } = offer.fixture();

    /** End the registration when the catalogue replies. */
    function readServer()
    {
      binding.registration.close();
      return Promise.resolve(state);
    }

    /** End the registration when the permission check replies. */
    function canUse()
    {
      binding.registration.close();
      return Promise.resolve(true);
    }

    if (stage === NativeTool.Catalogue)
      input.readServer.mockImplementation(readServer);
    if (stage === NativeTool.Access)
      input.canUse.mockImplementation(canUse);
    await expectNoOffer(offer, input);
  }

  it.each(cases)(`offers no ${offer.name} with %s`, refusesBinding);
  it.each(stages)(`offers no ${offer.name} when the caller closes during %s checks`,
    closesDuringAssembly);
}

const invalidStates: Partial<TurnToolServerState>[] = [
  { published: false }, { accountMode: NativeTool.Personal }, { accountMode: NativeTool.Company },
  { connectionId: 'external' }, { connectionId: null }, { serverId: 'external' },
  { serverInfo: { name: 'External instructions', version: '1' } },
  { serverInfo: { name: 'OpenCrane memory', version: '2' } },
  { discoveryTools: [] }, { policyTools: [] },
];

const deniedModes = [NativeTool.Ask, NativeTool.Blocked] as const;
const reviewChanges = [
  NativeTool.Unreviewed, NativeTool.Cost, NativeTool.MissingCost, NativeTool.Revision,
] as const;

/** Require a published, free, reviewed tool from the built-in Memory server. */
export function checkReviewedCatalogue(offer: Offer)
{
  /** An approval review cannot override a refusal or grant automatic access. */
  async function refusesPolicy(mode: typeof deniedModes[number])
  {
    const { state, input } = offer.fixture();
    state.policyTools[0]!.mode = mode;
    state.discoveryTools[0]!.review = { action: NativeTool.Description };
    await expectNoOffer(offer, input);
  }

  /** Replace one server setting or remove the catalogue. */
  async function refusesServer(changes: Partial<TurnToolServerState>)
  {
    const { state, input } = offer.fixture();
    Object.assign(state, changes);
    await expectNoOffer(offer, input);
  }

  /** Reject an unreviewed, paid or stale definition. */
  async function refusesReview(change: typeof reviewChanges[number])
  {
    const { state, input } = offer.fixture();
    const policy = state.policyTools[0]!;
    if (change === NativeTool.Unreviewed)
      policy.reviewed = false;
    if (change === NativeTool.Cost)
      policy.costCents = 1;
    if (change === NativeTool.MissingCost)
      delete policy.costCents;
    if (change === NativeTool.Revision)
      policy.revision = 'a'.repeat(64);
    await expectNoOffer(offer, input);
  }

  it.each(deniedModes)('refuses %s even with an approval review', refusesPolicy);
  it.each(invalidStates)('refuses an unavailable or replaced built-in server: %j', refusesServer);
  it.each(reviewChanges)('refuses changed review: %s', refusesReview);
}

/** Exercise altered wire examples supplied by each tool's own catalogue test. */
export function checkDefinitions(offer: Offer, changedDescription: string, changedLimit: string)
{
  const other = offer.name === NativeTool.Recall ? NativeTool.Remember : NativeTool.Recall;
  const changes = [
    '{', '{}', offer.definition.replace(offer.name, other), changedDescription, changedLimit,
    offer.definition.replace('"additionalProperties":false', '"additionalProperties":true'),
  ];

  /** Reject changes even when the stored revision still matches. */
  async function refusesDefinition(changed: string)
  {
    const { state, input } = offer.fixture();
    state.discoveryTools[0]!.definition = changed;
    await expectNoOffer(offer, input);
  }

  /** Reject an altered limit even after a fresh review approves the new digest. */
  async function refusesNewReviewedDefinition()
  {
    const { state, input } = offer.fixture();
    const changed = losslessJson(changedLimit);
    state.discoveryTools[0] = {
      name: offer.name, definition: changedLimit, revision: changed.digest,
    };
    state.policyTools[0]!.revision = changed.digest;
    await expectNoOffer(offer, input);
  }

  it.each(changes)('refuses altered definitions even when the saved revision is unchanged: %s',
    refusesDefinition);
  it('refuses a newly reviewed definition that differs from the built-in tool',
    refusesNewReviewedDefinition);
}

const wrongOwners = [
  [NativeTool.Person, ActorId.Bob], [NativeTool.Group, 'team'], [NativeTool.Notes, NativeTool.Assistant],
] as const;
const subjects = [NativeTool.Person, NativeTool.Assistant] as const;

/** Require grants for both subjects and a Memory scope owned by this member in this silo. */
export function checkPrivateScope(offer: Offer)
{
  /** Stop before disclosure if the selected collection belongs to another owner. */
  async function refusesScope(kind: typeof wrongOwners[number][0], owner: string)
  {
    const { input } = offer.fixture();
    input.scopeId = memoryScopeId('test', kind, owner);
    await expectNoOffer(offer, input);
    const serverCheck = expect(input.readServer);
    serverCheck.not.toHaveBeenCalled();
    const accessCheck = expect(input.canUse);
    accessCheck.not.toHaveBeenCalled();
  }

  /** Reject a member identifier used in a different silo. */
  async function refusesOtherSilo()
  {
    const { input } = offer.fixture();
    input.silo = 'elsewhere';
    await expectNoOffer(offer, input);
    const serverCheck = expect(input.readServer);
    serverCheck.not.toHaveBeenCalled();
  }

  /** Deny the selected grant and leave the other subject authorised. */
  async function refusesGrant(subject: typeof subjects[number])
  {
    const { input } = offer.fixture();

    /** Return the grant answer for the subject under test. */
    function canUse(_server: string, kind: typeof subjects[number])
    {
      return Promise.resolve(kind !== subject);
    }

    const request = { ...input, canUse };
    await expectNoOffer(offer, request);
  }

  it.each(wrongOwners)('refuses scope %s/%s before reading the catalogue', refusesScope);
  it('refuses a person scope from another silo', refusesOtherSilo);
  it.each(subjects)('refuses a missing %s grant', refusesGrant);
}

const entries = [NativeTool.Definition, NativeTool.Policy] as const;

/** Refuse an ambiguous definition or review, even when both copies agree. */
export function checkDuplicateEntries(offer: Offer)
{
  /** Duplicate exactly the selected entry. */
  async function refusesDuplicate(kind: typeof entries[number])
  {
    const { state, input } = offer.fixture();
    if (kind === NativeTool.Definition)
      state.discoveryTools.push(state.discoveryTools[0]!);
    if (kind === NativeTool.Policy)
      state.policyTools.push(state.policyTools[0]!);
    await expectNoOffer(offer, input);
  }

  it.each(entries)(`refuses duplicate ${offer.name} %s entries`, refusesDuplicate);
}
