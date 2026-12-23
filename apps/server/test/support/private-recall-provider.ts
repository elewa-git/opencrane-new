import { readModelEvents } from '@opencrane/models/testing/private-chat';
import { memoryRecallTool } from '@opencrane/events/memory-recall';
import { expect } from 'vitest';
import { z } from 'zod';

const namespace = 'mcp__memory';
const recall = { type: 'function', name: memoryRecallTool.name,
  description: memoryRecallTool.description, parameters: memoryRecallTool.inputSchema };
export const memoryTools = [{ type: 'namespace', name: namespace, tools: [recall] }];
const call = z.object({ type: z.literal('function_call'), name: z.literal('recall'),
  namespace: z.literal(namespace), call_id: z.string(), arguments: z.string() });
const completedCall = z.object({ type: z.literal('response.output_item.done'), item: call });
const output = z.object({ type: z.literal('function_call_output'), output: z.string(),
  call_id: z.string() });
const recalled = z.object({ result: z.object({ structuredContent: z.object({
  facts: z.tuple([z.object({ text: z.string() })]),
}) }) });

export function readRecallCall(body: string) {
  for (const event of readModelEvents(body)) {
    const parsed = completedCall.safeParse(event);
    if (parsed.success) return parsed.data.item;
  }
  throw new Error('Missing completed Recall request');
}

/** Ask for Recall on the first step, then answer from the matching tool output. */
export function privateRecallProvider(scopeId: string) {
  const item = { type: 'function_call', name: 'recall', namespace, call_id: 'personal-recall',
    arguments: JSON.stringify({ scopeId }) };
  const body = z.object({ model: z.string(), input: z.array(z.unknown()), tools: z.array(z.unknown()) });
  async function respond(request: Request) {
    const { model, input, tools } = body.parse(await request.json());
    expect(tools).toEqual(memoryTools);
    const result = output.safeParse(input.at(-1));
    let reply: object = { type: 'response.output_item.done', item };
    if (result.success) {
      if (result.data.call_id !== item.call_id) throw new Error('Unexpected Recall output');
      const memory = recalled.parse(JSON.parse(result.data.output));
      const text = memory.result.structuredContent.facts[0].text;
      reply = { type: 'response.output_text.delta', delta: text };
    }
    const complete = { type: 'response.completed', response: { status: 'completed', model } };
    const frames = 'data: ' + JSON.stringify(reply) + '\n\ndata: ' + JSON.stringify(complete) + '\n\n';
    return new Response(frames, { headers: { 'content-type': 'text/event-stream' } });
  }
  return respond;
}
