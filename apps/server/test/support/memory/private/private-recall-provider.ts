/** @file Simulate the provider that requests Recall and answers from its single returned fact. */

import { expect } from 'vitest';
import { z } from 'zod';

import { memoryRecallTool } from '@opencrane/events/memory-recall';
import { readModelEvents } from '@opencrane/models/testing/private-chat';
import { messageJsonSchema } from '@opencrane/protocol-json';

import { MemoryExample } from '../../../../../../tests/fixtures/computer/src/memory/private-catalogue.ts';

const namespace = 'mcp__memory';
const functionTool = 'function';
const namespaceTool = 'namespace';
const functionCall = 'function_call';
const callOutput = 'function_call_output';
const itemDone = 'response.output_item.done';
const textDelta = 'response.output_text.delta';
const finished = 'response.completed';
const completed = 'completed';
const callId = 'personal-recall';
const recall = {
  type: functionTool,
  name: memoryRecallTool.name,
  description: memoryRecallTool.description,
  parameters: memoryRecallTool.inputSchema,
};

/** Advertise exactly the private Recall definition that the first provider request must contain. */
export const memoryTools = [{ type: namespaceTool, name: namespace, tools: [recall] }];

const text = z.string();
const call = z.object({
  type: z.literal(functionCall),
  name: z.literal(MemoryExample.Recall),
  namespace: z.literal(namespace),
  call_id: text,
  arguments: text,
});
const completedCall = z.object({ type: z.literal(itemDone), item: call });
const output = z.object({ type: z.literal(callOutput), output: text, call_id: text });
const fact = z.object({ text });
const facts = z.tuple([fact]);
const structuredContent = z.object({ facts });
const result = z.object({ structuredContent });
const recalled = z.object({ result });
const messages = z.array(messageJsonSchema);
const body = z.object({ model: text, input: messages, tools: messages });

/** Find the first completed Recall call in the stream or fail the test before posting a result. */
export function readRecallCall(body: string)
{
  const events = messages.parse(readModelEvents(body));
  for (const event of events) {
    const parsed = completedCall.safeParse(event);
    if (parsed.success)
      return parsed.data.item;
  }
  throw new Error('Missing completed Recall request');
}

/** Ask for Recall on the first step, then answer from the matching tool output. */
export function privateRecallProvider(scopeId: string)
{
  const requestFields = { scopeId };
  const item = {
    type: functionCall,
    name: MemoryExample.Recall,
    namespace,
    call_id: callId,
    arguments: JSON.stringify(requestFields),
  };

  /** Check that the result belongs to this call before repeating the returned text. */
  function answer(input: z.output<typeof messages>)
  {
    const last = input.at(-1);
    const returned = output.safeParse(last);
    if (!returned.success)
      return { type: itemDone, item };
    if (returned.data.call_id !== item.call_id)
      throw new Error('Unexpected Recall output');
    const memory = recalled.parse(JSON.parse(returned.data.output));
    const delta = memory.result.structuredContent.facts[0].text;
    return { type: textDelta, delta };
  }

  /** Return one response event followed by the completion the gateway waits for. */
  async function respond(request: Request)
  {
    const { model, input, tools } = body.parse(await request.json());
    const offered = expect(tools);
    offered.toEqual(memoryTools);
    const reply = answer(input);
    const complete = { type: finished, response: { status: completed, model } };
    const frames = 'data: ' + JSON.stringify(reply) + '\n\ndata: ' + JSON.stringify(complete) + '\n\n';
    const options = { headers: { 'content-type': 'text/event-stream' } };
    return new Response(frames, options);
  }
  return respond;
}
