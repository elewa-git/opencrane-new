/** @file Check exactly which stored records can identify the current Computer. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import {
  computerClaimedDataSchema,
  computerReadyDataSchema,
  computerResumedDataSchema,
  containsLifecycleEvent,
  isComputerLifecycle,
} from '../src/lifecycle.ts';

const transitions = [
  'computer.claimed', 'computer.ready', 'computer.suspended',
  'computer.resumed', 'computer.lost', 'computer.retired',
];
const activity = [
  'computer.turn_started', 'computer.view_started', 'computer.view_stopped',
  'takeover.requested', 'file.uploaded', 'computer.ready_again',
];

/** Keep an unrelated desktop action from replacing the last known Computer state. */
function recogniseTransitions()
{
  for (const type of transitions)
  {
    const row = { event: { type } };
    assert.equal(isComputerLifecycle(type), true, type);
    assert.equal(containsLifecycleEvent(row), true, type);
  }
  for (const type of activity)
  {
    const row = { event: { type } };
    assert.equal(isComputerLifecycle(type), false, type);
    assert.equal(containsLifecycleEvent(row), false, type);
  }
}

it('recognises only changes that can replace the current Computer state', recogniseTransitions);

const computer = { assistantId: 'assistant_1', computerId: 'machine_2' };
const tokenId = 'token:reference_2';

function checksClaim()
{
  const claim = { ...computer, tokenId, generation: 2 };
  assert.deepEqual(computerClaimedDataSchema.parse(claim), claim);
  const refused = [
    { ...computer, tokenId },
    { ...claim, generation: 0 },
    { ...claim, generation: 1.5 },
    { ...claim, tokenId: 'unprefixed' },
    { ...claim, tokenId: 'token:spaces are invalid' },
    { ...claim, podUid: 'pod' },
  ];
  for (const record of refused)
  {
    const result = computerClaimedDataSchema.safeParse(record);
    assert.equal(result.success, false);
  }
}

function checksEarlierRecords()
{
  const resumed = { ...computer, tokenId };
  assert.deepEqual(computerReadyDataSchema.parse(computer), computer);
  assert.deepEqual(computerResumedDataSchema.parse(resumed), resumed);
  const invalid = { ...resumed, generation: 0 };
  const result = computerResumedDataSchema.safeParse(invalid);
  assert.equal(result.success, false);
}

it('requires a fresh claim to specify generation and token reference', checksClaim);
it('replays earlier readiness and resume records without a generation', checksEarlierRecords);
