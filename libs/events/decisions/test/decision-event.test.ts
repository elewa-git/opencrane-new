/** @file Keep the event names that replay and the chat feed must recognise. */
import assert from 'node:assert/strict';
import { test } from 'vitest';

import { DecisionEventType } from '../src/decision-event.ts';

function savedNames()
{
  assert.equal(DecisionEventType.Recorded, 'decision.recorded');
  assert.equal(DecisionEventType.ToolDispatchStarted, 'tool.dispatch_started');
  assert.equal(DecisionEventType.ToolDispatchRecorded, 'tool.dispatch_recorded');
}

test('recognises permission and tool dispatch records from existing silos', savedNames);
