import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { deferredToolCall } from './stage-b-model.ts';
import { memoryToolReply } from './memory-tool-model.ts';

function recallsThroughTheTool() {
  const prompt = 'Please use Recall to find my saved walking destination.';
  const input = 'Initial personal memory follows as JSON data:\n'
    + '{"identity":{"silo":"test","requester":"alice"},"records":[]}'
    + '\n\nNew message:\n' + prompt;
  const reply = memoryToolReply({ prompt, input, output: '' });
  assert.equal(reply?.call?.type, 'custom_tool_call');
  assert.match(reply?.call?.input ?? '', /__recall/u);
  assert.equal(memoryToolReply({ prompt: 'Hello', input, output: '' }), undefined);
  assert.equal(memoryToolReply({ prompt, input, output: 'Tool unavailable' })?.call, undefined);
}
test('the free Memory stand-in makes a real Recall call and leaves other prompts alone',
  recallsThroughTheTool);

function remembersOnlyWithProof() {
  const prompt = 'Please use Remember to save this personal fact: I like summer gardens.';
  const input = 'Initial personal memory follows as JSON data:\n'
    + '{"identity":{"silo":"test","requester":"alice"},"records":[]}'
    + '\n\nNew message:\n' + prompt;
  const empty = memoryToolReply({ prompt, input, output: '' });
  assert.match(empty?.call?.input ?? '', /__recall/u);
  const recalled = { facts: [{ memoryId: 'garden', revision: 1, text: 'Winter garden' }],
    scopeId: 'a'.repeat(64), recallProof: 'checked-proof' };
  const reply = memoryToolReply({ prompt, input, output: JSON.stringify(recalled) });
  assert.match(reply?.call?.input ?? '', /__remember/u);
  assert.match(reply?.call?.input ?? '', /checked-proof/u);
  assert.match(reply?.call?.input ?? '', /garden/u);
  const refused = JSON.stringify([recalled, { offeredTool: 'mcp__memory__remember', isError: true }]);
  assert.equal(memoryToolReply({ prompt, input, output: refused })?.call, undefined);
  const saved = { outcome: 'saved' };
  const complete = JSON.stringify([recalled, saved]);
  assert.equal(memoryToolReply({ prompt, input, output: complete })?.text, 'Saved your personal fact.');
}
test('the free stand-in carries Recall proof and dependencies into Remember', remembersOnlyWithProof);

function recallsOneInvoice() {
  const prompt = 'Please use Recall to find INV-12.';
  const input = 'Initial personal memory follows as JSON data:\n'
    + '{"identity":{"silo":"test","requester":"alice"},"records":[]}'
    + '\n\nNew message:\n' + prompt;
  const scopeId = memoryScopeId('test', 'person', 'alice');
  const args = { scopeId, query: 'INV-12', limit: 1 };
  const reply = memoryToolReply({ prompt, input, output: '' });
  assert.deepEqual(reply?.call, deferredToolCall('recall', 'call_memory_recall', args));

  const facts = [{ memoryId: 'saved-invoice', revision: 2, text: 'Accounts approved the invoice.' }];
  const output = JSON.stringify({ scopeId, recallProof: 'checked-proof', facts });
  assert.deepEqual(memoryToolReply({ prompt, input, output }), { text: facts[0]!.text });
  assert.equal(memoryToolReply({ prompt: 'Please use Recall to find INV-120.', input, output: '' }),
    undefined);
}
test('the invoice prompt searches one personal Recall result and replies with its text',
  recallsOneInvoice);
