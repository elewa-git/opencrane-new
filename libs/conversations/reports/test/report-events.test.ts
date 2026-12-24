import assert from 'node:assert/strict';
import { it } from 'vitest';

import { reportData } from '@opencrane/conversations-reports';
import { reportSchema } from '@opencrane/conversations-reports/schema';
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
const wire = {
  TurnStarted: 'agent.turn_started',
  TurnCompleted: 'agent.turn_completed',
  TurnFailed: 'agent.turn_failed',
  MessageDelta: 'agent.message_delta',
  MessageCompleted: 'agent.message_completed',
  ReasoningSummarised: 'agent.reasoning_summarised',
  OutputLost: 'agent.output_lost',
  PrivateExited: 'agent.private_exited',
  CommandRan: 'agent.command_ran',
  ToolCallStarted: 'agent.tool_call_started',
  ToolCallFinished: 'agent.tool_call_finished',
  NativeConsentRefused: 'agent.native_consent_refused',
  NativeRequestRefused: 'agent.native_request_refused',
  ServerAdmission: 'computer.turn_started',
  ModelError: 'model_error',
  Completed: 'completed',
  UnsupportedConsent: 'unsupported_native_consent',
  ShellRequest: 'shell',
  Declined: 'declined',
  BridgeInterrupted: 'bridge_interrupted',
  NativeCompletion: 'turn_completed',
  Restricted: 'restricted',
  MemoryFree: 'memory_free',
  SharedOnly: 'shared_only',
  PlainText: 'text',
  Conversation: 'conversation',
} as const;

const reports = [
  { type: wire.TurnStarted },
  { type: wire.TurnCompleted },
  { type: wire.TurnFailed, reason: wire.ModelError },
  { type: wire.MessageDelta, ...message },
  { type: wire.MessageCompleted, ...message },
  { type: wire.ReasoningSummarised, text: 'Summary' },
  { type: wire.OutputLost },
  { type: wire.PrivateExited },
  { type: wire.CommandRan, commandDigest: 'a'.repeat(64), exitCode: 0 },
  { type: wire.ToolCallStarted, ...tool },
  { type: wire.ToolCallFinished, ...tool, status: wire.Completed, durationMs: 75 },
  {
    type: wire.NativeConsentRefused,
    nativeRequestId: '17',
    serverName: 'oc_0123456789',
    serverId: 'mcp_1',
    reason: wire.UnsupportedConsent,
  },
  {
    type: wire.NativeRequestRefused,
    nativeRequestId: '19',
    requestKind: wire.ShellRequest,
    outcome: wire.Declined,
  },
];

function matchesSavedEvent(example: typeof reports[number])
{
  const frame = { ...identity, ...example };
  const report = reportSchema.parse(frame);
  assert.equal(report.type, example.type);
  const definition = getEventDefinition(report.type);
  if (!definition)
    throw new Error(`Unregistered Computer report ${report.type}`);

  assert.equal(definition.stream, wire.Conversation);
  const data = reportData(report, identity.assistantId);
  const parsed = definition.dataSchema.parse(data);
  assert.deepEqual(parsed, data);
}

it.each(reports)('maps $type to its saved conversation event', matchesSavedEvent);

function refusesOtherEvents()
{
  // A valid event name alone does not allow a Computer to request the write.
  const frame = { ...identity, type: wire.ServerAdmission };
  const result = reportSchema.safeParse(frame);
  assert.equal(result.success, false);
}

it('keeps Server turn admission outside the Computer report contract', refusesOtherEvents);

const turnStart = {
  ...identity,
  type: wire.TurnStarted,
  threadId: 'thread',
  sharingClass: wire.SharedOnly,
};

function checksStartChoice(executionMode: typeof wire.Restricted | typeof wire.MemoryFree)
{
  const start = { ...turnStart, executionMode };
  const report = reportSchema.parse(start);
  const fields = reportData(report, 'verified');
  const expected = {
    conversationId: identity.conversationId, turnId: identity.turnId, assistantId: 'verified',
    threadId: start.threadId, executionMode, sharingClass: wire.SharedOnly,
  };
  assert.deepEqual(fields, expected);
}

const permittedModes = [wire.Restricted, wire.MemoryFree] as const;
it.each(permittedModes)('keeps the checked execution choice %s', checksStartChoice);

function usesLegacyReason()
{
  const failure = { ...identity, type: wire.TurnFailed, nativeTermination: wire.NativeCompletion };
  const report = reportSchema.parse(failure);
  const fields = reportData(report, identity.assistantId);
  const expected = {
    conversationId: identity.conversationId, turnId: identity.turnId,
    reason: wire.BridgeInterrupted, nativeTermination: wire.NativeCompletion,
  };
  assert.deepEqual(fields, expected);
}

it('keeps the interruption reason for older failures without a reason', usesLegacyReason);

function writesPlainText()
{
  const frame = { ...identity, type: wire.MessageCompleted, ...message };
  const report = reportSchema.parse(frame);
  const fields = reportData(report, identity.assistantId);
  const expected = {
    conversationId: identity.conversationId, turnId: identity.turnId,
    messageId: message.messageId, contentType: wire.PlainText, utterance: message.text,
  };
  assert.deepEqual(fields, expected);
}

it('writes message text in the original plain text format', writesPlainText);

const unrecognised = 'not_supported';
const invalidChoices = [
  { ...turnStart, executionMode: unrecognised },
  { ...turnStart, sharingClass: unrecognised },
  { ...identity, type: wire.TurnFailed, nativeTermination: unrecognised },
  { ...identity, type: wire.TurnFailed, reason: unrecognised },
];

function refusesInvalidChoice(frame: typeof invalidChoices[number])
{
  const result = reportSchema.safeParse(frame);
  assert.equal(result.success, false);
}

it.for(invalidChoices)('rejects an unsupported report choice %#', refusesInvalidChoice);
