/** @file Check how stored events appear in a chat page and in live updates. */
import { assert, expect, it } from 'vitest';
import { eventRegistry } from '@opencrane/events/registry';
import { chatRowSchema, chatMessageSchema, chatFeedSchema } from '../src/feed.ts';
import type { ChatRow } from '../src/feed.types.ts';

/** Keep the member count and the presence of an assistant consistent with the chat mode. */
function checksCreatedConversation(): void
{
  const row = {
    id: 'created', position: 1, type: 'conversation.created', time: '2026-10-05T00:00:00Z',
    data: {
      conversationId: 'direct', createdBy: 'alice', mode: 'direct',
      participantIds: ['alice', 'bob'],
    },
  };
  const parsedRow = chatRowSchema.safeParse(row);
  assert.isTrue(parsedRow.success);
  const withAssistant = { ...row, data: { ...row.data, assistantId: 'assistant' } };
  const extraAssistant = chatRowSchema.safeParse(withAssistant);
  assert.isFalse(extraAssistant.success);
  const envelope = {
    version: 1, topic: 'conversation', conversationId: 'direct', type: 'event',
    position: 1, generation: 0, row: withAssistant,
  };
  const liveResult = chatMessageSchema.safeParse(envelope);
  assert.isFalse(liveResult.success);
  const thirdPerson = { ...row, data: { ...row.data, participantIds: ['alice', 'bob', 'carol'] } };
  const extraMember = chatRowSchema.safeParse(thirdPerson);
  assert.isFalse(extraMember.success);
  const legacy = { conversationId: 'old', createdBy: 'alice', assistantId: 'assistant' };
  const missingMode = { ...row, data: legacy };
  const legacyResult = chatRowSchema.safeParse(missingMode);
  assert.isTrue(legacyResult.success);
}
it('validates mode-correct creation in HTTP rows and realtime envelopes', checksCreatedConversation);

/** Check optional details while rejecting invalid types and out-of-range values. */
function validatesToolAndDecisionFields(): void
{
  const row = { id: 'tool', position: 1, type: 'agent.tool_call_finished',
    time: '2026-10-06T12:00:00Z', data: {
      turnId: 'turn', callId: 'call_1', serverId: 'fixture', toolName: 'write',
      status: 'completed', durationMs: 75, outcome: 'allow',
      requestId: 'request', approvalId: 'approval',
    } };
  const parsedRow = chatRowSchema.safeParse(row);
  assert.isTrue(parsedRow.success);
  const invalidFields = [
    { callId: 1 }, { serverId: [] }, { toolName: null }, { status: 'inProgress' },
    { durationMs: -1 }, { durationMs: 1.5 },
    { requestId: 1 }, { approvalId: false },
  ];
  for (const fields of invalidFields) {
    const invalid = { ...row, data: { ...row.data, ...fields } };
    const failed = chatRowSchema.safeParse(invalid);
    assert.isFalse(failed.success);
  }
}
it('validates optional tool progress and decision fields in chat rows', validatesToolAndDecisionFields);

/** Exercise the same wire data in the row check and in the complete feed. */
function acceptsExistingConversationRows(outcome: string): void
{
  const rows: ChatRow[] = [];
  const conversationStream = 'conversation';
  const toolCallPrefix = 'agent.tool_call_';
  for (const definition of Object.values(eventRegistry)) {
    if (definition.stream !== conversationStream)
      continue;
    if (definition.type.startsWith(toolCallPrefix))
      continue;
    const data = chatRowSchema.shape.data.parse(definition.example);
    const checkedData = expect(data);
    checkedData.toStrictEqual(definition.example);
    const row = { id: definition.type, position: rows.length + 1, type: definition.type,
      time: '2026-10-06T12:00:00Z', data };
    rows.push(row);
  }
  const delivered = { id: 'delivered', position: rows.length + 1, type: 'file.delivered',
    time: '2026-10-06T12:00:00Z', data: { fileId: 'file', outcome } };
  rows.push(delivered);
  const feed = { rows, position: rows.length, generation: 1, computerState: 'ready' };
  const page = chatFeedSchema.safeParse(feed);
  assert.isTrue(page.success);
  const message = { version: 1, topic: 'conversation', conversationId: 'chat', type: 'event',
    position: delivered.position, generation: 1, row: delivered };
  const parsedMessage = chatMessageSchema.safeParse(message);
  assert.isTrue(parsedMessage.success);
}
it.each(['saved', 'kept_existing'])(
  'loads existing conversation rows and an upload with outcome %s', acceptsExistingConversationRows);

/** Require a recognised outcome on each recorded decision. */
function validatesDecisionOutcome(): void
{
  const row = { id: 'decision', position: 1, type: 'decision.recorded',
    time: '2026-10-06T12:00:00Z', data: { turnId: 'turn', outcome: 'maybe' } };
  const parsedRow = chatRowSchema.safeParse(row);
  assert.isFalse(parsedRow.success);
  for (const outcome of ['allow', 'ask', 'deny']) {
    const decision = { ...row, data: { ...row.data, outcome } };
    const parsedDecision = chatRowSchema.safeParse(decision);
    assert.isTrue(parsedDecision.success);
  }
}
it('checks decision outcomes only on decision rows', validatesDecisionOutcome);

/** A refused dispatch can appear in chat even though the tool never ran. */
function acceptsRefusedDispatchOutcome(): void
{
  const row = { id: 'refused', position: 3, type: 'tool.dispatch_recorded',
    time: '2026-10-18T00:00:00Z', data: {
      conversationId: 'conversation', turnId: 'turn', callId: 'call',
      serverId: 'fixture', toolName: 'write',
      requestId: '00000000-0000-4000-8000-000000000001',
      logicalRequestId: 'a'.repeat(64), startedAt: '2026-10-18T00:00:00Z',
      durationMs: 0, outcome: 'not_dispatched', evidence: 'dispatch_refused',
    } };
  const parsedRow = chatRowSchema.safeParse(row);
  assert.isTrue(parsedRow.success);
  const message = { version: 1, topic: 'conversation', conversationId: 'conversation',
    type: 'event', position: 3, generation: 1, row };
  const parsedMessage = chatMessageSchema.safeParse(message);
  assert.isTrue(parsedMessage.success);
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
    const expectedPath = ['data', field];
    assert.deepEqual(result.error?.issues[0]?.path, expectedPath);
  }
}
it('points to the rejected field inside each chat event', identifiesInvalidDisplayFields);

/** Keep older rows readable and reject unreviewed command text. */
function checksCommandLabels(): void
{
  const row = { id: 'command', position: 2, type: 'agent.command_ran',
    time: '2026-11-09T10:00:00Z', data: { turnId: 'turn', exitCode: 0 } };
  const parsedRow = chatRowSchema.safeParse(row);
  assert.isTrue(parsedRow.success);
  const reviewed = { ...row, data: { ...row.data, activityLabel: 'Listed files' } };
  const privateText = { ...row, data: { ...row.data, activityLabel: 'Read private-report.pdf' } };
  const reviewedLabel = chatRowSchema.safeParse(reviewed);
  assert.isTrue(reviewedLabel.success);
  const rejectedLabel = chatRowSchema.safeParse(privateText);
  assert.isFalse(rejectedLabel.success);
}

it('accepts only reviewed command labels in chat rows, including older rows without one',
  checksCommandLabels);
