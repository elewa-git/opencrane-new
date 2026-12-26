/** @file Verify the gateway accepts a recorded tool result and refuses malformed follow-ups. */
import { expect, it } from 'vitest';

import codexFollowUp from './fixtures/codex-0.159.2-follow-up.json' with { type: 'json' };
import { fixture } from './fixture.ts';

/** Read the wire values from the captured request independently of the production validator. */
const capturedItem = {
  call: 'function_call',
  result: 'function_call_output',
  text: 'input_text',
} as const;

const model = 'gpt-6.1-sol';
const dailyCents = 2000;
const monthlyCents = 20000;
const outputTokens = 128;
const maximumNamespaceLength = 200;

/** Find the call whose result appears in the next model request. */
function isFunctionCall(item: (typeof codexFollowUp.input)[number])
{
  return item.type === capturedItem.call;
}

/** Find the tool output so mutations retain the captured call identifier. */
function isFunctionOutput(item: (typeof codexFollowUp.input)[number])
{
  return item.type === capturedItem.result;
}

/** Exercise unexpected fields, an oversized namespace and a malformed result part. */
function invalidContinuations()
{
  const functionCall = codexFollowUp.input.find(isFunctionCall);
  const functionOutput = codexFollowUp.input.find(isFunctionOutput);
  if (!functionCall || !functionOutput)
    throw new Error('Captured continuation missing');

  const namespace = 'x'.repeat(maximumNamespaceLength + 1);
  const output = [{ type: capturedItem.text, text: 'saved', unexpected: true }];
  return [
    { ...functionCall, unexpected: true },
    { ...functionOutput, unexpected: true },
    { ...functionCall, namespace },
    { ...functionOutput, output },
  ];
}

/** Prove malformed continuations do not reach the provider or reserve more funds. */
async function admitsCapturedFollowUp()
{
  const setup = await fixture(dailyCents, monthlyCents, false, model);
  try {
    const request = { ...codexFollowUp, model, max_output_tokens: outputTokens };
    const response = await setup.call({}, request);
    const admission = expect(response.status, response.text);
    admission.toBe(200);
    const initialCalls = setup.received();
    const initialCount = expect(initialCalls);
    initialCount.toBe(1);

    for (const item of invalidContinuations()) {
      const invalidRequest = { ...request, input: [item] };
      const refused = await setup.call({}, invalidRequest);
      const refusal = expect(refused.status, refused.text);
      refusal.toBe(403);
    }

    const totalCalls = setup.received();
    const finalCount = expect(totalCalls);
    finalCount.toBe(1);
    const reservations = expect(setup.actor.state.reservations);
    reservations.toHaveLength(1);
  } finally {
    await setup.close();
  }
}

it('admits the full captured Codex follow-up after an MCP tool result', admitsCapturedFollowUp);
