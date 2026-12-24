import { expect, it } from 'vitest';

import { reportData } from '@opencrane/conversations/computer-report';
import { reportSchema } from '@opencrane/conversations/computer-report/schema';
import { getEventDefinition } from '@opencrane/events/event-lookup';

const identity = {
  assistantId: 'assistant',
  turnId: 'turn',
  conversationId: 'chat',
  sequence: 1,
  previousSequence: 0,
};
const tool = { callId: 'call', serverId: 'mcp_1', toolName: 'write' };
const message = { messageId: 'message', text: 'Hello' };

// Pin the names sent by a Computer independently of the registry and the report reader.
const reports = [
  { type: 'agent.turn_started' },
  { type: 'agent.turn_completed' },
  { type: 'agent.turn_failed', reason: 'model_error' },
  { type: 'agent.message_delta', ...message },
  { type: 'agent.message_completed', ...message },
  { type: 'agent.reasoning_summarised', text: 'Summary' },
  { type: 'agent.output_lost' },
  { type: 'agent.private_exited' },
  { type: 'agent.command_ran', commandDigest: 'a'.repeat(64), exitCode: 0 },
  { type: 'agent.tool_call_started', ...tool },
  { type: 'agent.tool_call_finished', ...tool, status: 'completed', durationMs: 75 },
  {
    type: 'agent.native_consent_refused',
    nativeRequestId: '17',
    serverName: 'oc_0123456789',
    serverId: 'mcp_1',
    reason: 'unsupported_native_consent',
  },
  {
    type: 'agent.native_request_refused',
    nativeRequestId: '19',
    requestKind: 'shell',
    outcome: 'declined',
  },
];

function matchesSavedEvent(example: typeof reports[number])
{
  const frame = { ...identity, ...example };
  const report = reportSchema.parse(frame);
  expect(report.type).toBe(example.type);
  const definition = getEventDefinition(report.type);
  if (!definition)
    throw new Error(`Unregistered Computer report ${report.type}`);

  expect(definition.stream).toBe('conversation');
  const data = reportData(report, identity.assistantId);
  expect(definition.dataSchema.parse(data)).toEqual(data);
}

it.each(reports)('maps $type to its saved conversation event', matchesSavedEvent);

function refusesOtherEvents()
{
  // A valid event name alone does not allow a Computer to request the write.
  const frame = { ...identity, type: 'computer.turn_started' };
  expect(reportSchema.safeParse(frame).success).toBe(false);
}

it('keeps Server turn admission outside the Computer report contract', refusesOtherEvents);
