import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { rejectedScreenshotIds, uploadedFile } from '../../files/records/saved-upload';
import { isBudgetStop, shouldShowMaintenance, toolKind, transcript, turnOutcome } from './chat-state';

it('keeps message text and referenced files in one turn', () => {
  const rows: ChatRow[] = [
    { id: 'upload', position: 1, type: 'file.uploaded', time: '2026-11-09T10:00:00Z',
      data: { conversationId: 'chat', fileId: 'file', uploadedBy: 'me',
        name: 'notes.txt', size: 5, mime: 'text/plain' } },
    { id: 'message', position: 2, type: 'message.posted', time: '2026-11-09T10:01:00Z',
      data: { text: 'Read this', authorId: 'me', attachmentIds: ['file'] } },
  ];
  const turns = transcript(rows, 'me');
  expect(turns.filter(turn => turn.author === 'you')).toEqual([
    expect.objectContaining({ id: 'message', text: 'Read this',
      files: ['uploads/chat/file/notes.txt'] }),
  ]);
});

it('shows maintenance only for a starting computer after the usual wait', () => {
  expect(shouldShowMaintenance('starting', 14, false)).toBe(false);
  expect(shouldShowMaintenance('starting', 15, false)).toBe(true);
  expect(shouldShowMaintenance('starting', 15, true)).toBe(false);
  expect(shouldShowMaintenance('ready', 15, false)).toBe(false);
  expect(shouldShowMaintenance('recovering', 15, false)).toBe(false);
});

it('keeps created and modified workspace files but omits deleted files', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-04T10:00:00Z',
      data: { text: 'Update the report', authorId: 'me' } },
    { id: 'created', position: 2, type: 'agent.file_changed', time: '2026-10-04T10:01:00Z',
      data: { turnId: 'message', path: 'report.md', changeType: 'created' } },
    { id: 'deleted', position: 3, type: 'agent.file_changed', time: '2026-10-04T10:02:00Z',
      data: { turnId: 'message', path: 'old-report.md', changeType: 'deleted' } },
  ];

  const turns = transcript(rows, 'me');
  const agentTurn = turns.find(isAgentTurn);

  expect(agentTurn?.files).toEqual(['report.md']);
});

it('renders a rejected screenshot turn without exposing its file name', () => {
  const rows: ChatRow[] = [{ id: 'rejected', position: 1, type: 'file.rejected',
    time: '2026-10-02T10:42:01Z', data: {
      conversationId: 'chat', fileId: 'screen', uploadedBy: 'me', name: 'secret-name.png',
      size: 421888, sha256: 'hash', reason: 'infected',
      screenshot: { computerId: 'computer', generation: 4,
        capturedAt: '2026-10-02T10:42:00Z', width: 1440, height: 900 },
    } }];
  const turn = transcript(rows, 'me')[0];
  expect(turn?.screenshotRejected).toBe(true);
  expect(turn?.author).toBe('you');
  expect(turn?.files).toEqual([]);
  expect(JSON.stringify(turn)).not.toContain('secret-name.png');
  expect(rejectedScreenshotIds(rows)).toEqual(['screen']);
});

it('ignores rejected ordinary uploads and validates screenshot facts and size', () => {
  const rejected: ChatRow[] = [{ id: 'rejected-upload', position: 1, type: 'file.rejected',
    time: '2026-10-02T10:42:00Z', data: {
      conversationId: 'chat', fileId: 'upload', uploadedBy: 'me', name: 'brief.pdf',
      size: 100, sha256: 'hash', reason: 'infected',
    } }];
  expect(transcript(rejected, 'me')).toEqual([]);
  expect(rejectedScreenshotIds(rejected)).toEqual([]);
  const uploaded: ChatRow = { id: 'screen', position: 2, type: 'file.uploaded',
    time: '2026-10-02T10:42:00Z', data: {
      conversationId: 'chat', fileId: 'screen', uploadedBy: 'me', name: 'screen.png',
      size: 421888, mime: 'image/png',
      screenshot: { computerId: 'computer', generation: 4,
        capturedAt: '2026-10-02T10:42:00Z', width: 1440, height: 900 },
    } };
  expect(uploadedFile(uploaded)).toMatchObject({ size: 421888,
    screenshot: { width: 1440, height: 900 } });
});

it('names transcript tool records without adding fields to them', () => {
  expect(toolKind({ id: 'failed', label: 'Reply failed', detail: 'Run interrupted',
    failed: true, time: '2026-10-04T10:00:00Z' })).toBe('Agent run');
  expect(toolKind({ id: 'command', label: 'Command completed', detail: 'Exit code 0',
    failed: false, time: '2026-10-04T10:00:00Z' })).toBe('Computer command');
  expect(toolKind({ id: 'call', callId: 'call-1', label: 'read_order',
    detail: 'Tool call completed', failed: false, status: 'completed',
    time: '2026-10-09T10:00:00Z' })).toBe('Governed tool call');
});

it('shows safe command labels and explains familiar exit codes', () => {
  const rows: ChatRow[] = [
    { id: 'request', position: 1, type: 'message.posted', time: '2026-10-04T10:00:00Z',
      data: { authorId: 'me', text: 'Work' } },
    { id: 'old', position: 2, type: 'agent.command_ran', time: '2026-10-04T10:01:00Z',
      data: { turnId: 'request', exitCode: 0 } },
    { id: 'missing', position: 3, type: 'agent.command_ran', time: '2026-10-04T10:02:00Z',
      data: { turnId: 'request', exitCode: 127, activityLabel: 'Ran a Python script' } },
    { id: 'other', position: 4, type: 'agent.command_ran', time: '2026-10-04T10:03:00Z',
      data: { turnId: 'request', exitCode: 2, activityLabel: 'Listed files' } },
    { id: 'cannot-start', position: 5, type: 'agent.command_ran',
      time: '2026-10-04T10:04:00Z', data: { turnId: 'request', exitCode: 126 } },
    { id: 'timed-out', position: 6, type: 'agent.command_ran',
      time: '2026-10-04T10:05:00Z', data: { turnId: 'request', exitCode: 124 } },
    { id: 'out-of-memory', position: 7, type: 'agent.command_ran',
      time: '2026-10-04T10:06:00Z', data: { turnId: 'request', exitCode: 137 } },
  ];
  const tools = transcript(rows, 'me').find(isAgentTurn)?.tools;
  expect(tools).toMatchObject([
    { label: 'Ran a command', detail: 'Completed', failed: false },
    { label: 'Ran a Python script', detail: 'The program is not installed on the computer',
      failed: true },
    { label: 'Listed files', detail: 'Failed (exit code 2)', failed: true },
    { detail: 'The program could not be started', failed: true },
    { detail: 'Stopped: took too long or ran out of memory', failed: true },
    { detail: 'Stopped: took too long or ran out of memory', failed: true },
  ]);
});

it('shows recorded native refusal with its request reference and no tool call', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-16T10:00:00Z',
      data: { text: 'Help with this file', authorId: 'me' } },
    { id: 'refusal', position: 2, type: 'agent.native_consent_refused',
      time: '2026-10-16T10:00:01Z', data: { turnId: 'message', conversationId: 'chat',
        nativeRequestId: 'native-request-92', serverName: 'Files server',
        reason: 'unsupported_native_consent' } },
  ];
  const refusal = transcript(rows, 'me').find(isAgentTurn)?.tools[0];
  expect(refusal).toMatchObject({
    nativeRequestId: 'native-request-92', serverName: 'Files server',
    turnId: 'message', failed: true,
  });
  expect(refusal?.callId).toBeUndefined();
  expect(toolKind(refusal!)).toBe('Native consent request');
  delete rows[1]!.data.serverName;
  const withoutServer = transcript(rows, 'me').find(isAgentTurn)?.tools[0];
  expect(withoutServer?.nativeRequestId).toBe('native-request-92');
  expect(withoutServer?.serverName).toBeUndefined();
});

it('keeps a completed turn incomplete when the private reply output was lost', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-06T10:00:00Z',
      data: { text: 'Review this', authorId: 'me' } },
    { id: 'started', position: 2, type: 'agent.turn_started', time: '2026-10-06T10:00:01Z',
      data: { turnId: 'message', executionMode: 'restricted' } },
    { id: 'lost', position: 3, type: 'agent.output_lost', time: '2026-10-06T10:01:00Z',
      data: { turnId: 'message' } },
    { id: 'completed', position: 4, type: 'agent.turn_completed', time: '2026-10-06T10:01:01Z',
      data: { turnId: 'message' } },
  ];

  const agentTurn = transcript(rows, 'me').find(isAgentTurn);

  expect(agentTurn?.state).toBe('lost');
  expect(agentTurn?.executionMode).toBe('restricted');
  expect(agentTurn?.text).toBe('');
  expect(turnOutcome(agentTurn!)).toBe("Didn't complete · nothing was repeated");
});

it('keeps raw failure codes out of tool details', () => {
  const rows: ChatRow[] = [
    { id: 'request', position: 1, type: 'message.posted', time: '2026-10-06T10:02:00Z',
      data: { authorId: 'me', text: 'Request' } },
    { id: 'failed', position: 2, type: 'agent.turn_failed', time: '2026-10-06T10:03:00Z',
      data: { turnId: 'request', reason: 'computer_lost' } },
  ];
  const lost = transcript(rows, 'me').at(-1)!;
  expect(lost.state).toBe('failed');
  expect(lost.tools[0]?.label).toBe('Reply failed');
  expect(lost.reason).toBe('computer_lost');
  expect(lost.tools[0]?.detail).toBe('Computer was lost');
  rows[1]!.data.reason = 'model_error';
  const modelFailure = transcript(rows, 'me').at(-1)!.tools[0]!;
  expect(modelFailure.detail).toBe('Run interrupted');
  expect(modelFailure.label).toBe('Reply incomplete');
  expect(toolKind(modelFailure)).toBe('Agent run');
});

const completedToolCases = [
  { status: 'completed', failed: false, detail: 'Tool call completed' },
  { status: 'failed', failed: true, detail: 'Tool call failed' },
  { status: undefined, failed: false, detail: 'Tool call finished' },
 ] as const;

function assertFinishedToolState(
  toolCase: (typeof completedToolCases)[number],
): void {
  const { status, failed, detail } = toolCase;
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'Read the order' } },
    { id: 'started', position: 2, type: 'agent.tool_call_started',
      time: '2026-10-09T10:00:01Z', data: { turnId: 'message', callId: 'call-1',
        serverId: 'erp', toolName: 'read_order' } },
    { id: 'finished', position: 3, type: 'agent.tool_call_finished',
      time: '2026-10-09T10:00:02Z', data: { turnId: 'message', callId: 'call-1',
        serverId: 'erp', toolName: 'read_order', ...(status ? { status } : {}),
        durationMs: 240 } },
  ];

  const tool = transcript(rows, 'me').find(isAgentTurn)?.tools[0];

  expect(tool).toMatchObject({ id: 'started', callId: 'call-1', label: 'read_order',
    status: status ?? 'finished', failed, detail, durationMs: 240 });
  expect(tool?.time).toBe('2026-10-09T10:00:01Z');
}

it.each(completedToolCases)('updates live tool activity to $status', assertFinishedToolState);

it('keeps a finished tool visible when the saved history has no start row', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'Read the order' } },
    { id: 'finished', position: 2, type: 'agent.tool_call_finished',
      time: '2026-10-09T10:00:02Z', data: { turnId: 'message', callId: 'call-1',
        serverId: 'erp', toolName: 'read_order', status: 'completed' } },
  ];

  const tool = transcript(rows, 'me').find(isAgentTurn)?.tools[0];

  expect(tool).toMatchObject({ id: 'finished', label: 'read_order', status: 'completed',
    detail: 'Tool call completed' });
});

it('describes a restricted tool refusal without exposing its internal reason', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'Run the tool' } },
    { id: 'failed', position: 2, type: 'agent.turn_failed', time: '2026-10-09T10:00:01Z',
      data: { turnId: 'message', reason: 'restricted_tool_refused' } },
  ];

  const tool = transcript(rows, 'me').find(isAgentTurn)?.tools[0];

  expect(tool?.detail).toBe('Tool access refused');
  expect(JSON.stringify(tool)).not.toContain('restricted_tool_refused');
  expect(tool?.detail).not.toMatch(/no review/i);
});

it('ignores a late tool reply after the server ended the turn', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'Read the order' } },
    { id: 'started', position: 2, type: 'agent.tool_call_started',
      time: '2026-10-09T10:00:01Z', data: { turnId: 'message', callId: 'call-1',
        serverId: 'erp', toolName: 'read_order' } },
    { id: 'ended', position: 3, type: 'agent.turn_failed', time: '2026-10-09T10:00:02Z',
      data: { turnId: 'message', reason: 'bridge_interrupted' } },
    { id: 'late-finish', position: 4, type: 'agent.tool_call_finished',
      time: '2026-10-09T10:00:03Z', data: { turnId: 'message', callId: 'call-1',
        serverId: 'erp', toolName: 'read_order', status: 'completed' } },
  ];

  const turn = transcript(rows, 'me').find(isAgentTurn);

  expect(turn?.state).toBe('failed');
  const unconfirmedTool = turn?.tools.find(isCallOne);
  expect(unconfirmedTool).toMatchObject({
    status: 'unconfirmed', detail: 'No finish report was received before the turn ended',
  });
  expect(turn?.tools[0]?.failed).toBe(false);
  expect(turn?.tools[0]?.status).not.toBe('completed');
});

function isCallOne(tool: { callId?: string }): boolean {
  return tool.callId === 'call-1';
}

const endedTurnCases = [
  { eventType: 'agent.turn_completed', state: 'done' },
  { eventType: 'agent.turn_failed', state: 'failed' },
  { eventType: 'agent.output_lost', state: 'lost' },
] as const;

function assertUnconfirmedToolAfterEnd(
  turnCase: (typeof endedTurnCases)[number],
): void {
  const { eventType, state } = turnCase;
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'Read the order' } },
    { id: 'started', position: 2, type: 'agent.tool_call_started',
      time: '2026-10-09T10:00:01Z', data: { turnId: 'message', callId: 'call-1',
        serverId: 'erp', toolName: 'read_order' } },
    { id: 'ended', position: 3, type: eventType, time: '2026-10-09T10:00:02Z',
      data: { turnId: 'message' } },
  ];

  const agentTurn = transcript(rows, 'me').find(isAgentTurn);

  expect(agentTurn?.state).toBe(state);
  expect(agentTurn?.endedAt).toBe('2026-10-09T10:00:02Z');
  expect(agentTurn?.tools[0]?.status).toBe('unconfirmed');
  expect(agentTurn?.tools[0]?.failed).toBe(false);
}

it.each(endedTurnCases)(
  'marks an unfinished tool unconfirmed when its turn ends',
  assertUnconfirmedToolAfterEnd,
);

it('keeps a stop request pending and accepts tool finishes until the turn ends', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'Read the order' } },
    { id: 'started', position: 2, type: 'agent.tool_call_started',
      time: '2026-10-09T10:00:01Z', data: { turnId: 'message', callId: 'call-1',
        serverId: 'erp', toolName: 'read_order' } },
    { id: 'stop-requested', position: 3, type: 'agent.turn_stop_requested',
      time: '2026-10-09T10:00:02Z', data: { turnId: 'message' } },
    { id: 'finished', position: 4, type: 'agent.tool_call_finished',
      time: '2026-10-09T10:00:03Z', data: { turnId: 'message', callId: 'call-1',
        serverId: 'erp', toolName: 'read_order', status: 'completed' } },
  ];

  const turn = transcript(rows, 'me').find(isAgentTurn);

  expect(turn?.state).toBe('working');
  expect(turn?.endedAt).toBeUndefined();
  expect(turn?.tools[0]?.status).toBe('completed');

  rows.push({ id: 'ended', position: 5, type: 'agent.turn_failed',
    time: '2026-10-09T10:00:04Z',
    data: { turnId: 'message', reason: 'bridge_interrupted' } });
  const stoppedTurn = transcript(rows, 'me').find(isAgentTurn);
  expect(stoppedTurn?.state).toBe('stopped');
  expect(stoppedTurn?.endedAt).toBe('2026-10-09T10:00:04Z');
});

it('does not restore a saved Stop request as Stopping after reload', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'Read the order' } },
    { id: 'stop-requested', position: 2, type: 'agent.turn_stop_requested',
      time: '2026-10-09T10:00:02Z', data: { turnId: 'message' } },
  ];

  const reloadedTurn = transcript(rows, 'me').find(isAgentTurn);

  expect(reloadedTurn?.state).toBe('working');
  expect(reloadedTurn?.stopRequested).toBe(true);
});

it('marks only the matching budget stop and ends work that never started', () => {
  const rows: ChatRow[] = [
    { id: 'first', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'First' } },
    { id: 'manual', position: 2, type: 'agent.turn_stop_requested',
      time: '2026-10-09T10:00:01Z', data: { turnId: 'first', reason: 'requester_stop' } },
    { id: 'second', position: 3, type: 'message.posted', time: '2026-10-09T10:00:02Z',
      data: { authorId: 'me', text: 'Second' } },
    { id: 'budget', position: 4, type: 'agent.turn_stop_requested',
      time: '2026-10-09T10:00:03Z', data: { turnId: 'second', reason: 'budget' } },
  ];
  const turns = transcript(rows, 'me').filter(isAgentTurn);
  expect(isBudgetStop(rows[1]!)).toBe(false);
  expect(isBudgetStop(rows[3]!)).toBe(true);
  expect(turns[0]?.budgetStop).toBeUndefined();
  expect(turns[1]?.budgetStop).toBe('budget_exhausted');
  expect(turns[1]?.state).toBe('stopped');
  expect(turns[1]?.endedAt).toBe('2026-10-09T10:00:03Z');
  expect(turns[1]).not.toHaveProperty('endReportedAt');
  expect(turnOutcome(turns[1]!)).toBe('Stopped · nothing was repeated');
  rows.push({ id: 'ended', position: 5, type: 'agent.turn_failed',
    time: '2026-10-09T10:00:04Z', data: { turnId: 'second' } });
  expect(transcript(rows, 'me').filter(isAgentTurn)[1]?.endedAt)
    .toBe('2026-10-09T10:00:03Z');
  expect(transcript(rows, 'me').filter(isAgentTurn)[1])
    .toHaveProperty('endReportedAt', '2026-10-09T10:00:04Z');
  rows.push({ id: 'later-end', position: 6, type: 'agent.turn_completed',
    time: '2026-10-09T10:00:05Z', data: { turnId: 'second' } });
  expect(transcript(rows, 'me').filter(isAgentTurn)[1])
    .toHaveProperty('endReportedAt', '2026-10-09T10:00:04Z');
});

it('shows started budget work as stopping until its ending report arrives', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-09T10:00:00Z', data: { authorId: 'me', text: 'Work' } },
    { id: 'started', position: 2, type: 'agent.turn_started',
      time: '2026-10-09T10:00:01Z', data: { turnId: 'message' } },
    { id: 'stop', position: 3, type: 'agent.turn_stop_requested',
      time: '2026-10-09T10:00:02Z', data: { turnId: 'message', reason: 'budget' } },
  ];
  expect(transcript(rows, 'me').find(isAgentTurn)?.state).toBe('stopping');
  rows.push({ id: 'ended', position: 4, type: 'agent.turn_failed',
    time: '2026-10-09T10:00:03Z',
    data: { turnId: 'message', reason: 'bridge_interrupted' } });
  const stoppedTurn = transcript(rows, 'me').find(isAgentTurn);
  expect(stoppedTurn?.state).toBe('stopped');
  expect(stoppedTurn?.tools).toEqual([]);
});

it('keeps a completed turn completed when a late Stop request is replayed', () => {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-09T10:00:00Z',
      data: { authorId: 'me', text: 'Read the order' } },
    { id: 'ended', position: 2, type: 'agent.turn_completed',
      time: '2026-10-09T10:00:01Z', data: { turnId: 'message' } },
    { id: 'stop-requested', position: 3, type: 'agent.turn_stop_requested',
      time: '2026-10-09T10:00:02Z', data: { turnId: 'message' } },
  ];

  const completedTurn = transcript(rows, 'me').find(isAgentTurn);

  expect(completedTurn?.state).toBe('done');
});

function isAgentTurn(turn: { author: string }): boolean {
  return turn.author === 'agent';
}

function assertStoppedReply(stoppingTurnId: string): void {
  const rows: ChatRow[] = [
    { id: 'request', position: 1, type: 'message.posted',
      time: '2026-10-22T10:00:00Z', data: { authorId: 'me', text: 'Write a long reply' } },
    { id: 'started', position: 2, type: 'agent.turn_started',
      time: '2026-10-22T10:00:01Z', data: { turnId: 'request' } },
    { id: 'partial', position: 3, type: 'agent.message_delta',
      time: '2026-10-22T10:00:02Z',
      data: { turnId: 'request', messageId: 'reply', text: 'The kept partial reply' } },
    { id: 'stop', position: 4, type: 'agent.turn_stop_requested',
      time: '2026-10-22T10:00:03Z', data: { turnId: 'request' } },
    { id: 'ended', position: 5, type: 'agent.turn_failed',
      time: '2026-10-22T10:00:04Z',
      data: { turnId: 'request', reason: 'bridge_interrupted' } },
  ];

  const turns = transcript(rows, 'me', stoppingTurnId);
  const stopped = turns.find(isAgentTurn)!;

  expect(stopped.state).toBe('stopped');
  expect(stopped.text).toBe('The kept partial reply');
  expect(turnOutcome(stopped)).toBe('Stopped · partial reply kept');
  expect(stopped.tools).toEqual([]);
}

it.each(['request', ''])('shows only the stopped outcome live and after reload: %s',
  assertStoppedReply);

interface FailureAfterStopCase {
  reason: string;
  stopRequested: boolean;
  stopped: boolean;
  detail: string;
}

const failureAfterStopCases: FailureAfterStopCase[] = [
  { reason: 'restricted_tool_refused', stopRequested: true, stopped: false,
    detail: 'Tool access refused' },
  { reason: 'model_error', stopRequested: true, stopped: false, detail: 'Run interrupted' },
  { reason: 'stop_interrupted', stopRequested: true, stopped: true, detail: '' },
  { reason: 'bridge_interrupted', stopRequested: true, stopped: true, detail: '' },
  { reason: 'bridge_interrupted', stopRequested: false, stopped: false,
    detail: 'Run interrupted' },
];

function assertFailureAfterStop(testCase: FailureAfterStopCase): void {
  const rows: ChatRow[] = [
    { id: 'request', position: 1, type: 'message.posted',
      time: '2026-10-22T10:00:00Z', data: { authorId: 'me', text: 'Write a long reply' } },
    { id: 'started', position: 2, type: 'agent.turn_started',
      time: '2026-10-22T10:00:01Z', data: { turnId: 'request' } },
    { id: 'partial', position: 3, type: 'agent.message_delta',
      time: '2026-10-22T10:00:02Z',
      data: { turnId: 'request', messageId: 'reply', text: 'The kept partial reply' } },
  ];
  if (testCase.stopRequested) {
    rows.push({ id: 'stop', position: 4, type: 'agent.turn_stop_requested',
      time: '2026-10-22T10:00:03Z', data: { turnId: 'request', reason: 'requester_stop' } });
  }
  rows.push({ id: 'ended', position: 5, type: 'agent.turn_failed',
    time: '2026-10-22T10:00:04Z', data: { turnId: 'request', reason: testCase.reason } });

  let stoppingTurnId = '';
  if (testCase.stopRequested) stoppingTurnId = 'request';
  const live = transcript(rows, 'me', stoppingTurnId).find(isAgentTurn)!;
  const reloaded = transcript(rows, 'me').find(isAgentTurn)!;
  expect(live).toEqual(reloaded);
  expect(live.text).toBe('The kept partial reply');
  if (testCase.stopped) {
    expect(live.state).toBe('stopped');
    expect(turnOutcome(live)).toBe('Stopped · partial reply kept');
    expect(live.tools).toEqual([]);
  } else {
    expect(live.state).toBe('failed');
    expect(turnOutcome(live)).toBe('Reply did not complete · partial reply kept');
    const label = testCase.reason === 'model_error' ? 'Reply incomplete' : 'Reply failed';
    expect(live.tools).toEqual([
      { id: 'ended', label, detail: testCase.detail, failed: true,
        time: '2026-10-22T10:00:04Z' },
    ]);
  }
}

it.each(failureAfterStopCases)(
  'keeps the saved failure outcome live and on replay: $reason, Stop=$stopRequested',
  assertFailureAfterStop,
);

function showsAssistantFileOnce() {
  const data = { conversationId: 'chat', fileId: 'file', uploadedBy: 'me', name: 'report.txt',
    size: 10, mime: 'text/plain', turnId: 'request' };
  const rows: ChatRow[] = [
    { id: 'request', position: 0, type: 'message.posted', time: '',
      data: { authorId: 'me', text: 'Create a file' } },
    { id: 'upload', position: 1, type: 'file.uploaded', time: '', data },
    { id: 'card', position: 2, type: 'agent.file_changed', time: '',
      data: { turnId: 'request', path: 'uploads/chat/file/report.txt', changeType: 'created' } },
    { id: 'refused', position: 3, type: 'agent.file_changed', time: '',
      data: { turnId: 'request', path: 'unavailable', changeType: 'deleted', reason: 'macros' } },
  ];
  const turns = transcript(rows, 'me');
  expect(turns).toHaveLength(2);
  expect(turns[1]?.author).toBe('agent');
  expect(turns[1]?.files).toEqual(['uploads/chat/file/report.txt']);
  expect(turns[1]?.tools[0]?.detail).toContain('contains macros');
}
it('shows one assistant file card and a plain refusal', showsAssistantFileOnce);

function explainsTheModelOutputLimit() {
  const rows: ChatRow[] = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-12-02T08:00:00Z',
      data: { authorId: 'me', text: 'Make a slide deck' } },
    { id: 'failed', position: 2, type: 'agent.turn_failed', time: '2026-12-02T08:01:00Z',
      data: { turnId: 'message', reason: 'model_output_limit' } },
  ];
  const turn = transcript(rows, 'me').at(-1);
  expect(turn?.state).toBe('failed');
  expect(turn?.tools[0]?.detail).toBe(
    'The model reached its response length limit before it could finish. Ask for a smaller reply.',
  );
}

it('explains the model response length limit in a saved failed turn', explainsTheModelOutputLimit);

function explainsRemovedModelAccess() {
  const rows: ChatRow[] = [
    { id: 'request', position: 1, type: 'message.posted', time: '2026-12-09T00:00:00Z',
      data: { authorId: 'me', text: 'Hello' } },
    { id: 'failed', position: 2, type: 'agent.turn_failed', time: '2026-12-09T00:00:01Z',
      data: { turnId: 'request', reason: 'model_access_refused' } },
  ];
  const turns = transcript(rows, 'me');
  const turn = turns.at(-1)!;
  expect(turn.state).toBe('failed');
  expect(turn.tools).toEqual([]);
  expect(turnOutcome(turn)).toBe('You no longer have access to this model. Ask an admin.');
}
it('explains removed model access in the saved chat without a generic failure line',
  explainsRemovedModelAccess);
