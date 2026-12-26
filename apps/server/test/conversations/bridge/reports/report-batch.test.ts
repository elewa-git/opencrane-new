import { expect, it } from 'vitest';
import { ZodError } from 'zod';

import { canCombineReports } from '../../../../src/chat/reports/reports.ts';

const first = {
  type: 'agent.message_delta',
  sequence: 1,
  previousSequence: 0,
  conversationId: 'conversation',
  turnId: 'turn',
  assistantId: 'assistant',
  requesterId: 'alice',
  messageId: 'reply',
  text: 'Hello',
};
const next = { ...first, sequence: 2, previousSequence: 1, text: '!' };

function checksCombinedLength()
{
  expect(canCombineReports(first, next, 127_999)).toBe(true);
  expect(canCombineReports(first, next, 128_000)).toBe(false);
}

it('counts earlier text when enforcing the 128,000 character limit', checksCombinedLength);

const separate = [
  { name: 'a gap', change: { previousSequence: 0 } },
  { name: 'a repeated sequence', change: { sequence: 1 } },
  { name: 'a completed message', change: { type: 'agent.message_completed' } },
  { name: 'another message', change: { messageId: 'other' } },
  { name: 'another turn', change: { turnId: 'other' } },
  { name: 'another conversation', change: { conversationId: 'other' } },
  { name: 'another assistant', change: { assistantId: 'other' } },
  { name: 'another requester', change: { requesterId: 'other' } },
  { name: 'a thread', change: { threadId: 'thread' } },
  { name: 'a change of execution mode', change: { executionMode: 'restricted' } },
];

function keepsSeparate(testCase: typeof separate[number])
{
  const changed = { ...next, ...testCase.change };
  expect(canCombineReports(first, changed, first.text.length)).toBe(false);
}

it.each(separate)('keeps text separate across $name', keepsSeparate);

function withExtraField()
{
  const unexpected = { ...next, extra: true };
  return canCombineReports(first, unexpected, first.text.length);
}

function withInvalidText()
{
  const invalid = { ...first, text: 42 };
  return canCombineReports(invalid, next, first.text.length);
}

function refusesMalformedReports()
{
  expect(withExtraField).toThrow(ZodError);
  expect(withInvalidText).toThrow(ZodError);
}

it('checks both reports before comparing their fields', refusesMalformedReports);
