import { strict as assert } from 'node:assert';

import { it } from 'vitest';

import { messageObjectSchema } from '@opencrane/protocol-json';

import { chatGptRequestBody, requestSchema } from '../src/admission/model-request.ts';
import codexFollowUp from './fixtures/codex-0.159.2-follow-up.json' with { type: 'json' };

const exampleCall = 'custom_tool_call';
const exampleOutput = 'custom_tool_call_output';
const exampleText = 'input_text';

const call = { type: exampleCall, id: 'ct_read', call_id: 'call_read',
  name: 'exec', namespace: 'functions', input: 'text(await tools.read({}));' };
const output = { type: exampleOutput, call_id: call.call_id,
  output: [{ type: exampleText, text: 'The quote costs 12500 euro cents.' }] };

type ExampleCall = Omit<typeof call, 'namespace'> & {
  namespace?: string | { name: string } | undefined;
};

function continuation(item: ExampleCall)
{
  return { model: 'gpt-6.1-sol', stream: true, max_output_tokens: 2000,
    input: [item, output] };
}

function acceptsNamespace()
{
  const request = continuation(call);
  const checked = requestSchema.parse(request);
  assert.deepStrictEqual(checked, request);
  const legacy = { ...call, namespace: undefined };
  const legacyRequest = continuation(legacy);
  const result = requestSchema.safeParse(legacyRequest);
  assert.strictEqual(result.success, true);
}
it('keeps the namespace on a custom tool call when Codex sends its result', acceptsNamespace);

function refusesUnexpectedFields()
{
  const invalidCalls = [
    { ...call, namespace: 'x'.repeat(201) },
    { ...call, namespace: { name: 'functions' } },
    { ...call, unexpected: true },
  ];
  for (const invalid of invalidCalls) {
    const invalidRequest = continuation(invalid);
    const result = requestSchema.safeParse(invalidRequest);
    assert.strictEqual(result.success, false);
  }
  const invalidOutput = { ...output, namespace: 'functions' };
  const request = { ...continuation(call), input: [call, invalidOutput] };
  const result = requestSchema.safeParse(request);
  assert.strictEqual(result.success, false);
}
it('still refuses oversized namespaces, wrong types and unknown fields', refusesUnexpectedFields);

function preparesPersonalFollowUp()
{
  const { store, ...followUp } = codexFollowUp;
  const model = 'gpt-6.1-sol';
  const proxyRequest = { ...followUp, model, max_output_tokens: 2000 };
  const checked = requestSchema.parse(proxyRequest);
  const body = chatGptRequestBody(checked);
  const personal = messageObjectSchema.parse(JSON.parse(body));
  const expected = { ...codexFollowUp, model, stream: true, store: false };
  assert.deepStrictEqual(personal, expected);
  assert.deepStrictEqual(checked, proxyRequest);
  const result = requestSchema.safeParse(personal);
  assert.strictEqual(result.success, false);
}
it('streams a personal tool follow-up without storage and keeps the organisation output bound',
  preparesPersonalFollowUp);

const exampleFunction = 'function';

function preservesJsonParameters()
{
  const wire = '{"__proto__":true,"options":[{"__proto__":null},false,null,1e999]}';
  const parameters = messageObjectSchema.parse(JSON.parse(wire));
  const tool = { type: exampleFunction, name: 'lookup', parameters };
  const request = { ...continuation(call), tools: [tool] };
  const result = requestSchema.parse(request);
  const expected = { options: [{ ['__proto__']: null }, false, null, Infinity] };
  const checked = [{ ...tool, parameters: expected }];
  assert.deepStrictEqual(result.tools, checked);
}
it('retains nested JSON in function parameters and omits the reserved top-level key',
  preservesJsonParameters);

function rejectsNonJsonParameters()
{
  const parameters = { options: [Symbol('not JSON')] };
  const tool = { type: exampleFunction, name: 'lookup', parameters };
  const request = { ...continuation(call), tools: [tool] };
  const result = requestSchema.safeParse(request);
  assert.strictEqual(result.success, false);
}
it('rejects a non-JSON value supplied directly inside a tool parameter', rejectsNonJsonParameters);
