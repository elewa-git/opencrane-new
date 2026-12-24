import { expect, it } from 'vitest';
import { event } from '@opencrane/event-store/testing';
import { requireEgressTurn, requireSavedEgressTurn } from '../src/admission/egress-admission.ts';

const start = event('start', 'computer-assistant', 'computer.turn_started');
const chat = { task: 'chat_turn' };
const memory = { ...chat, executionMode: 'restricted' };
const unavailable = 'Web access unavailable for this turn';

/** The same token may represent a personal or team assistant until its history is checked. */
function checksSavedKind()
{
  function beforeHistory()
  {
    requireEgressTurn(memory);
  }

  function forTeam()
  {
    requireEgressTurn(memory, 'team');
  }

  expect(beforeHistory).toThrow(unavailable);
  expect(forTeam).toThrow(unavailable);
  requireEgressTurn(memory, 'personal');
}

it('allows restricted Memory web use only with the saved personal kind', checksSavedKind);

const refused = [
  { ...memory, rootId: 'shared-budget' },
  { ...memory, rootId: null },
  { ...memory, rootId: false },
  { ...memory, sharingClass: 'shared_only' },
  { ...chat, executionMode: 'new_mode' },
  { ...chat, sharingClass: '' },
  { task: 'native_descendant' },
  {},
];

/** Missing or different permissions cannot count as a personal Memory exception. */
function refusesOtherTurns(turn: (typeof refused)[number])
{
  function check()
  {
    requireEgressTurn(turn, 'personal');
  }

  function checkSaved()
  {
    requireSavedEgressTurn({ ...start, data: turn }, 'personal');
  }

  expect(check).toThrow(unavailable);
  expect(checkSaved).toThrow(unavailable);
}

it.each(refused)('refuses a restricted or unrelated saved turn %j', refusesOtherTurns);

/** The restricted Memory exception does not affect ordinary chat activity. */
function permitsOrdinaryChats()
{
  requireEgressTurn(chat);
  const unrestricted = { ...chat, executionMode: 'memory_free', rootId: 'existing' };
  requireEgressTurn(unrestricted, 'team');
  requireSavedEgressTurn({ ...start, data: unrestricted }, 'team');
}

it('retains ordinary chat and Memory-free access', permitsOrdinaryChats);

const damaged = [
  { ...chat, executionMode: null },
  { ...chat, executionMode: false },
  { ...chat, sharingClass: null },
  { ...chat, sharingClass: 0 },
  { task: ['chat_turn'] },
];

/** An unrecognised restriction is never equivalent to its absence. */
function refusesMalformedTurn(data: (typeof damaged)[number])
{
  function check()
  {
    requireSavedEgressTurn({ ...start, data }, 'personal');
  }

  expect(check).toThrow(unavailable);
}

it.each(damaged)('keeps malformed turn restrictions closed %j', refusesMalformedTurn);
