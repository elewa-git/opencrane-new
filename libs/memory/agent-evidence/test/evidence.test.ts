/** @file Reject a Memory write with evidence for a different turn or different facts. */
import { expect, it } from 'vitest';
import { MemoryRefused } from '@opencrane/memory';
import type { Reference } from '../src/admission.types.ts';
import { checkEvidence } from '../src/evidence.ts';
import type { RequestedTurn, SavedTurn, TurnEvidence } from '../src/evidence.types.ts';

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
  operation: 'remember',
};
const correction: RequestedTurn = { ...request, operation: 'correct' };
const removal: RequestedTurn = { ...request, operation: 'forget' };
const loaded: NonNullable<TurnEvidence['chat']['memoryContext']> = {
  status: 'loaded',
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
  { saved, chat: { memoryContext: { ...loaded, status: 'prepared' } } },
  { saved, chat: { memoryContext: { ...loaded, status: 'ended' } } },
  { saved, chat: { memoryContext: { ...loaded, status: 'invalidated' } } },
];

/** A change belongs to exactly one signed turn, even after a computer restarts. */
function refusesDifferentTurn(change: Partial<RequestedTurn>)
{
  function submit()
  {
    checkEvidence({ ...request, ...change }, evidence, [first, second]);
  }
  expect(submit).toThrow(MemoryRefused);
}

/** Withhold changes until Recall loads the facts and after the turn ends. */
function refusesUnavailable(source: TurnEvidence)
{
  function submit()
  {
    checkEvidence(request, source, [first, second]);
  }
  expect(submit).toThrow(MemoryRefused);
}

const invalidReferences = [
  { reason: 'missing', references: [first] },
  { reason: 'duplicate', references: [first, second, second] },
  { reason: 'stale', references: [previous, second] },
  { reason: 'different scope', references: [elsewhere, second] },
  { reason: 'extra', references: [first, second, previous] },
];

/** Match the entire set, including the scope and revision of each fact. */
function refusesDifferentReferences(entry: { references: Reference[] })
{
  function submit()
  {
    checkEvidence(request, evidence, entry.references);
  }
  expect(submit).toThrow(MemoryRefused);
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
  expect(submit).toThrow(MemoryRefused);
}

/** A replacement must stand on its own, even if the dependency is older. */
function refusesSelfReference(dependency: Reference)
{
  function submit()
  {
    checkEvidence(correction, evidence, [second, dependency], first);
  }
  expect(submit).toThrow(MemoryRefused);
}

/** Checking the full list alone cannot authorise removal of an unloaded revision. */
function refusesMissingTarget()
{
  function submit()
  {
    checkEvidence(removal, evidence, [first, second], previous);
  }
  expect(submit).toThrow(MemoryRefused);
}

/** Corrections supply the target separately. Forget supplies the entire loaded list. */
function acceptsMatchingFacts()
{
  const dependencies = [second];
  checkEvidence(request, evidence, [second, first]);
  checkEvidence(correction, evidence, dependencies, first);
  expect(dependencies).toEqual([second]);
  checkEvidence(removal, evidence, [second, first], first);
}

it.each(differentTurns)('refuses a different turn %j', refusesDifferentTurn);
it.each(unavailable)('refuses missing or inactive evidence %#', refusesUnavailable);
it.each(invalidReferences)('refuses $reason evidence', refusesDifferentReferences);
it('checks the signed scope as well as the loaded references', refusesOutsideScope);
it.each([first, previous])('refuses dependence on target revision $revision', refusesSelfReference);
it('refuses Forget for a revision the assistant did not see', refusesMissingTarget);
it('accepts matching facts in either order without changing the input', acceptsMatchingFacts);
