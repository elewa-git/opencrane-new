/** @file Verify the gateway accepts a recorded tool result and refuses malformed follow-ups. */
import { expect, it } from 'vitest';

import codexFollowUp from './fixtures/codex-0.159.2-follow-up.json' with { type: 'json' };
import { fixture } from './fixture.ts';

async function admitsCapturedFollowUp() {
  const setup = await fixture(2000, 20000, false, 'gpt-6.1-sol');
  try {
    const request = { ...codexFollowUp, model: 'gpt-6.1-sol', max_output_tokens: 128 };
    const response = await setup.call({}, request);
    expect(response.status, response.text).toBe(200);
    expect(setup.received()).toBe(1);
    const functionCall = request.input.find(isFunctionCall);
    const functionOutput = request.input.find(isFunctionOutput);
    if (!functionCall || !functionOutput) throw new Error('Captured continuation missing');
    const invalidItems = [
      { ...functionCall, unexpected: true },
      { ...functionOutput, unexpected: true },
      { ...functionCall, namespace: 'x'.repeat(201) },
      { ...functionOutput, output: [{ type: 'input_text', text: 'saved', unexpected: true }] },
    ];
    for (const item of invalidItems) {
      const invalidRequest = { ...request, input: [item] };
      const refused = await setup.call({}, invalidRequest);
      expect(refused.status, refused.text).toBe(403);
    }
    expect(setup.received()).toBe(1);
    expect(setup.actor.state.reservations).toHaveLength(1);
  } finally {
    await setup.close();
  }
}
it('admits the full captured Codex follow-up after an MCP tool result', admitsCapturedFollowUp);

function isFunctionCall(item: (typeof codexFollowUp.input)[number]) {
  return item.type === 'function_call';
}
function isFunctionOutput(item: (typeof codexFollowUp.input)[number]) {
  return item.type === 'function_call_output';
}
