import { assert, expect, it } from 'vitest';
import { eventRegistry } from '@opencrane/events/registry';
import { chatContextSchema } from '../src/chat.ts';
import { sessionDefaults, sessionDefaultsSchema } from '@opencrane/protocol-conversations/session-defaults';
import { chatRowSchema, chatMessageSchema, chatFeedSchema, type ChatRow } from '../src/index.ts';

it('validates mode-correct creation in HTTP rows and realtime envelopes', () => {
  const row = {
    id: 'created', position: 1, type: 'conversation.created', time: '2026-10-05T00:00:00Z',
    data: {
      conversationId: 'direct', createdBy: 'alice', mode: 'direct',
      participantIds: ['alice', 'bob'],
    },
  };
  expect(chatRowSchema.safeParse(row).success).toBe(true);
  const withAssistant = { ...row, data: { ...row.data, assistantId: 'assistant' } };
  expect(chatRowSchema.safeParse(withAssistant).success).toBe(false);
  const envelope = {
    version: 1, topic: 'conversation', conversationId: 'direct', type: 'event',
    position: 1, generation: 0, row: withAssistant,
  };
  expect(chatMessageSchema.safeParse(envelope).success).toBe(false);
  const thirdPerson = { ...row, data: { ...row.data, participantIds: ['alice', 'bob', 'carol'] } };
  expect(chatRowSchema.safeParse(thirdPerson).success).toBe(false);
  const missingMode = { ...row, data: { conversationId: 'old', createdBy: 'alice', assistantId: 'assistant' } };
  expect(chatRowSchema.safeParse(missingMode).success).toBe(true);
});

function validatesToolAndDecisionFields() {
  const row = { id: 'tool', position: 1, type: 'agent.tool_call_finished',
    time: '2026-10-06T12:00:00Z', data: {
      turnId: 'turn', callId: 'call_1', serverId: 'fixture', toolName: 'write',
      status: 'completed', durationMs: 75, outcome: 'allow',
      requestId: 'request', approvalId: 'approval',
    } };
  expect(chatRowSchema.safeParse(row).success).toBe(true);
  const invalidFields = [
    { callId: 1 }, { serverId: [] }, { toolName: null }, { status: 'inProgress' },
    { durationMs: -1 }, { durationMs: 1.5 },
    { requestId: 1 }, { approvalId: false },
  ];
  for (const fields of invalidFields) {
    const invalid = { ...row, data: { ...row.data, ...fields } };
    expect(chatRowSchema.safeParse(invalid).success).toBe(false);
  }
}
it('validates optional tool progress and decision fields in chat rows', validatesToolAndDecisionFields);

/** Exercise the same wire data in the row check and in the complete feed. */
function acceptsExistingConversationRows(outcome: string) {
  const rows: ChatRow[] = [];
  for (const definition of Object.values(eventRegistry)) {
    if (definition.stream !== 'conversation') continue;
    if (definition.type.startsWith('agent.tool_call_')) continue;
    const data = chatRowSchema.shape.data.parse(definition.example);
    expect(data).toStrictEqual(definition.example);
    const row = { id: definition.type, position: rows.length + 1, type: definition.type,
      time: '2026-10-06T12:00:00Z', data };
    rows.push(row);
  }
  const delivered = { id: 'delivered', position: rows.length + 1, type: 'file.delivered',
    time: '2026-10-06T12:00:00Z', data: { fileId: 'file', outcome } };
  rows.push(delivered);
  const feed = { rows, position: rows.length, generation: 1, computerState: 'ready' };
  expect(chatFeedSchema.safeParse(feed).success).toBe(true);
  const message = { version: 1, topic: 'conversation', conversationId: 'chat', type: 'event',
    position: delivered.position, generation: 1, row: delivered };
  expect(chatMessageSchema.safeParse(message).success).toBe(true);
}
it.each(['saved', 'kept_existing'])(
  'loads existing conversation rows and an upload with outcome %s', acceptsExistingConversationRows);

function validatesDecisionOutcome() {
  const row = { id: 'decision', position: 1, type: 'decision.recorded',
    time: '2026-10-06T12:00:00Z', data: { turnId: 'turn', outcome: 'maybe' } };
  expect(chatRowSchema.safeParse(row).success).toBe(false);
  for (const outcome of ['allow', 'ask', 'deny']) {
    const decision = { ...row, data: { ...row.data, outcome } };
    expect(chatRowSchema.safeParse(decision).success).toBe(true);
  }
}
it('checks decision outcomes only on decision rows', validatesDecisionOutcome);

function acceptsRefusedDispatchOutcome() {
  const row = { id: 'refused', position: 3, type: 'tool.dispatch_recorded',
    time: '2026-10-18T00:00:00Z', data: {
      conversationId: 'conversation', turnId: 'turn', callId: 'call',
      serverId: 'fixture', toolName: 'write',
      requestId: '00000000-0000-4000-8000-000000000001',
      logicalRequestId: 'a'.repeat(64), startedAt: '2026-10-18T00:00:00Z',
      durationMs: 0, outcome: 'not_dispatched', evidence: 'dispatch_refused',
    } };
  expect(chatRowSchema.safeParse(row).success).toBe(true);
  const message = { version: 1, topic: 'conversation', conversationId: 'conversation',
    type: 'event', position: 3, generation: 1, row };
  expect(chatMessageSchema.safeParse(message).success).toBe(true);
}
it('accepts a refused not-sent tool outcome in chat', acceptsRefusedDispatchOutcome);

/** Keep the failing field visible to callers when the event has a stricter display rule. */
function identifiesInvalidDisplayFields(): void
{
  const row = { id: 'row', position: 1, time: '2026-10-06T12:00:00Z' };
  const cases = [
    { type: 'agent.tool_call_started', data: { status: 'pending' }, field: 'status' },
    { type: 'agent.tool_call_finished', data: { status: 'pending' }, field: 'status' },
    { type: 'decision.recorded', data: { outcome: 'maybe' }, field: 'outcome' },
    { type: 'agent.native_consent_refused', field: 'reason', data: {
      conversationId: 'chat', turnId: 'turn', nativeRequestId: 'call', serverName: 'clock',
      reason: 'accepted',
    } },
  ];
  for (const { type, data, field } of cases)
  {
    const invalid = { ...row, type, data };
    const result = chatRowSchema.safeParse(invalid);
    expect(result.error?.issues[0]?.path).toEqual(['data', field]);
  }
}
it('points to the rejected field inside each chat event', identifiesInvalidDisplayFields);

function checksDefaultModes(): void
{
  const personal = 'memory_free';
  const shared = 'restricted';
  assert.deepEqual(sessionDefaults('personal'), { executionMode: personal });
  assert.deepEqual(sessionDefaults('team'), { executionMode: shared });
  const extra = sessionDefaultsSchema.safeParse({ executionMode: shared, approved: true });
  assert.isFalse(extra.success);
  const unsupportedValue = 'unrecognised';
  const other = sessionDefaultsSchema.safeParse({ executionMode: unsupportedValue });
  assert.isFalse(other.success);
}
it('offers only the recognised composer modes without any permission fields', checksDefaultModes);

function contextRoles()
{
  const context = { memberId: 'alice', assistantId: null };
  const legacy = chatContextSchema.parse(context);
  assert.isUndefined(legacy.role);
  const expected = ['owner', 'admin', 'member'] as const;
  for (const role of expected)
  {
    const reply = { ...context, role };
    const parsed = chatContextSchema.parse(reply);
    assert.strictEqual(parsed.role, role);
  }
  const unsupported = { ...context, role: 'administrator' };
  const result = chatContextSchema.safeParse(unsupported);
  assert.isFalse(result.success);
}

it('accepts the three member roles and older chat contexts without a role', contextRoles);
