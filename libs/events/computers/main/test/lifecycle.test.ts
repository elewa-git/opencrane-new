import assert from 'node:assert/strict';
import { it } from 'vitest';
import { containsLifecycleEvent, isComputerLifecycle } from '../src/lifecycle.ts';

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
