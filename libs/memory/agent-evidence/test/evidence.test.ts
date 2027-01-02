/** @file Reject a Memory write with evidence for a different turn or different facts. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import { MemoryRefused } from '@opencrane/memory';

import type { Reference } from '../src/admission.types.ts';
import { checkEvidence } from '../src/evidence.ts';
import type { RequestedTurn, SavedTurn, TurnEvidence } from '../src/evidence.types.ts';

/** Use independent wire examples for tool requests, recorded facts and refusal cases. */
const tools = {
  remember: 'remember',
  correct: 'correct',
  forget: 'forget',
} as const;
const contexts = {
  loaded: 'loaded',
  prepared: 'prepared',
  ended: 'ended',
  invalidated: 'invalidated',
} as const;
const mismatches = {
  missing: 'missing',
  duplicate: 'duplicate',
  stale: 'stale',
  outside: 'different scope',
  extra: 'extra',
} as const;

const scopeId = 'a'.repeat(64);
const first = { scopeId, memoryId: 'first', revision: 2 };
const previous = { ...first, revision: 1 };
const second = { scopeId, memoryId: 'second', revision: 1 };
const elsewhere = { ...first, scopeId: 'b'.repeat(64) };
const saved: SavedTurn = {
  requesterId: 'person',
  assistantId: 'assistant',
  computerId: 'computer',
  generation: 5,
  conversationId: 'conversation',
  turnId: 'turn',
  threadId: 'thread',
};
const request: RequestedTurn = {
  requester: saved.requesterId,
  assistant: saved.assistantId,
  computer: saved.computerId,
  generation: saved.generation,
  conversation: saved.conversationId,
  turn: saved.turnId,
  thread: saved.threadId,
  scopes: [scopeId],
  operation: tools.remember,
};
const correction: RequestedTurn = { ...request, operation: tools.correct };
const removal: RequestedTurn = { ...request, operation: tools.forget };
const loaded: NonNullable<TurnEvidence['chat']['memoryContext']> = {
  status: contexts.loaded,
  references: [first, second],
};
const chat = { memoryContext: loaded };
const evidence = { saved, chat };

const differentTurns = [
  { requester: 'another-person' },
  { assistant: 'another-assistant' },
  { computer: 'another-computer' },
  { generation: 6 },
  { conversation: 'another-conversation' },
  { turn: 'another-turn' },
  { thread: 'another-thread' },
];

const unavailable: TurnEvidence[] = [
  { saved: undefined, chat },
  { saved, chat: { memoryContext: undefined } },
  { saved, chat: { memoryContext: { ...loaded, status: contexts.prepared } } },
  { saved, chat: { memoryContext: { ...loaded, status: contexts.ended } } },
  { saved, chat: { memoryContext: { ...loaded, status: contexts.invalidated } } },
];

/** A change belongs to exactly one signed turn, even after a computer restarts. */
function refusesDifferentTurn(change: Partial<RequestedTurn>)
{
  function submit()
  {
    checkEvidence({ ...request, ...change }, evidence, [first, second]);
  }
  assert.throws(submit, MemoryRefused);
}

/** Withhold changes until Recall loads the facts and after the turn ends. */
function refusesUnavailable(source: TurnEvidence)
{
  function submit()
  {
    checkEvidence(request, source, [first, second]);
  }
  assert.throws(submit, MemoryRefused);
}

type InvalidReferences = {
  reason: string;
  references: Reference[];
};

const invalidReferences: InvalidReferences[] = [
  { reason: mismatches.missing, references: [first] },
  { reason: mismatches.duplicate, references: [first, second, second] },
  { reason: mismatches.stale, references: [previous, second] },
  { reason: mismatches.outside, references: [elsewhere, second] },
  { reason: mismatches.extra, references: [first, second, previous] },
];

/** Match the entire set, including the scope and revision of each fact. */
function refusesDifferentReferences(entry: InvalidReferences)
{
  function submit()
  {
    checkEvidence(request, evidence, entry.references);
  }
  assert.throws(submit, MemoryRefused);
}

/** A reference from a different scope must fail even when both lists agree. */
function refusesOutsideScope()
{
  const references = [elsewhere, second];
  const source = { saved, chat: { memoryContext: { ...loaded, references } } };
  function submit()
  {
    checkEvidence(request, source, references);
  }
  assert.throws(submit, MemoryRefused);
}

/** A replacement must stand on its own, even if the dependency is older. */
function refusesSelfReference(dependency: Reference)
{
  function submit()
  {
    checkEvidence(correction, evidence, [second, dependency], first);
  }
  assert.throws(submit, MemoryRefused);
}

/** Checking the full list alone cannot authorise removal of an unloaded revision. */
function refusesMissingTarget()
{
  function submit()
  {
    checkEvidence(removal, evidence, [first, second], previous);
  }
  assert.throws(submit, MemoryRefused);
}

/** Corrections supply the target separately. Forget supplies the entire loaded list. */
function acceptsMatchingFacts()
{
  const dependencies = [second];
  checkEvidence(request, evidence, [second, first]);
  checkEvidence(correction, evidence, dependencies, first);
  assert.deepEqual(dependencies, [second]);
  checkEvidence(removal, evidence, [second, first], first);
}

it.each(differentTurns)('refuses a different turn %j', refusesDifferentTurn);
it.each(unavailable)('refuses missing or inactive evidence %#', refusesUnavailable);
it.each(invalidReferences)('refuses $reason evidence', refusesDifferentReferences);
it('checks the signed scope as well as the loaded references', refusesOutsideScope);
it.each([first, previous])('refuses dependence on target revision $revision', refusesSelfReference);
it('refuses Forget for a revision the assistant did not see', refusesMissingTarget);
it('accepts matching facts in either order without changing the input', acceptsMatchingFacts);
