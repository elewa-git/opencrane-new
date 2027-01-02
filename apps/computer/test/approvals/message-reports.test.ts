/** @file Check which identifiers can accompany a completed assistant message on the bridge. */

import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { it } from 'vitest';
import type { JsonValue } from '../../src/json/message.types.ts';
import { itemReport } from '../../src/reports/item-reports.ts';
import { parseTurn } from '../../src/turns/input/turn-frame.ts';
import { memoryFreeExecution } from '../support/bridge-examples.ts';

const finished = 'item/completed';
const assistantReply = 'agentMessage';
const savedReply = 'agent.message_completed';
const tokenLifetimeMs = 60_000;

function completion(id?: JsonValue)
{
  const input = {
    id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Hello', token: 'fixture', expiresAt: Date.now() + tokenLifetimeMs,
    executionMode: memoryFreeExecution,
  };
  const turn = parseTurn(input);
  const text = 'Here is your answer';
  const message = { type: assistantReply, text };
  const item = id === undefined ? message : { ...message, id };
  return itemReport(turn, { item }, finished);
}

function preservesMessageIds()
{
  const text = 'Here is your answer';
  const expected = { type: savedReply, data: { messageId: '42', text } };
  deepStrictEqual(completion('42'), expected);
  deepStrictEqual(completion(42), expected);
}

function skipsInvalidIds()
{
  strictEqual(completion(), undefined);
  for (const value of [null, false, ['42'], { id: '42' }])
    strictEqual(completion(value), undefined);
}

it('saves the identifier for a completed text or numbered message', preservesMessageIds);
it('does not create a message identifier from a missing or malformed field', skipsInvalidIds);
