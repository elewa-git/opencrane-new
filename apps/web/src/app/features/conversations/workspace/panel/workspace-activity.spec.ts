import { assert } from 'vitest';
import { chatRowSchema, type ApprovalCard } from '@opencrane/protocol';
import { ChatSession } from '../../../../../../state/conversations/chat-session';
import type { WorkspacePost } from '../../../../../../test/support/workspace-capture.types';
import { closePanelDialog, openPanelDialog } from '../../../../../../test/support/dialog-fixture';
import { appendedChatResponse } from '../../../../../../test/support/workspace-message';
import {
  installWorkspaceBrowser, createCaptureWorkspace, sendConversationRow, toolRows,
  runningToolRows, sendConversationReady,
} from '../../../../../../test/support/workspace-capture';

installWorkspaceBrowser();

it('shows newest activity first while keeping transcript lines in saved order', async () => {
  const rows = toolRows();
  rows.push({ id: 'newer-command', position: 3, type: 'agent.command_ran',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', exitCode: 0,
      activityLabel: 'Listed files' } });
  const capture = await createCaptureWorkspace(rows);
  function recordId(record: { id: string }): string { return record.id; }
  function lineId(line: Element): string { return line.id; }
  const activityIds = capture.fixture.componentInstance['activity']().map(recordId);
  expect(activityIds).toEqual(['newer-command', 'command']);
  const transcriptLines = [...capture.root.querySelectorAll('.tool-line')];
  const transcriptIds = transcriptLines.map(lineId);
  expect(transcriptIds).toEqual(['tool-command', 'tool-newer-command']);
  capture.fixture.destroy();
});

it('shows a masked command in Activity only after a member expands its row', async () => {
  const rows = toolRows();
  rows.push({ id: 'masked', position: 3, type: 'agent.command_ran',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', exitCode: 0,
      activityLabel: 'Searched files', preview: 'rg ••• •••' } });
  const capture = await createCaptureWorkspace(rows);
  try {
    const tabs = [...capture.root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const activityTab = tabs.find(tab => tab.textContent?.includes('Activity'));
    activityTab?.click();
    capture.fixture.detectChanges();
    const panel = capture.root.querySelector('[aria-label="Activity"]');
    expect(panel?.textContent).not.toContain('rg ••• •••');
    const button = panel?.querySelector<HTMLButtonElement>('.activity-row');
    button?.click();
    capture.fixture.detectChanges();
    expect(panel?.querySelector('.activity-preview')?.textContent).toContain('rg ••• •••');
    expect(panel?.querySelectorAll('.activity-preview')).toHaveLength(1);
  } finally {
    capture.fixture.destroy();
  }
});

/** Include the server name required by Protocol so the refusal reaches the transcript. */
function nativeRefusalRows(nativeRequestId: string)
{
  const message = chatRowSchema.parse({
    id: 'message', position: 1, type: 'message.posted',
    time: '2026-10-16T10:00:00Z', data: { text: 'Help', authorId: 'me' },
  });
  const refusal = chatRowSchema.parse({
    id: 'refused', position: 2, type: 'agent.native_consent_refused',
    time: '2026-10-16T10:00:01Z', data: {
      turnId: 'message', conversationId: 'chat', serverName: 'Files server',
      nativeRequestId, reason: 'unsupported_native_consent',
    },
  });
  return [message, refusal];
}

it.each(['old first', 'new first'] as const)(
  'ignores an old native detail reply after the same drawer reopens: %s',
  async order => {
    const rows = nativeRefusalRows('native-92');
    const context = await createCaptureWorkspace(rows);
    const workspace = context.fixture.componentInstance;
    expect(workspace['activity']()[0]?.nativeRequestId).toBe('native-92');
    const record = { id: 'refused', label: 'Unsupported native consent', detail: '',
      failed: true, time: '2026-10-16T10:00:01Z', nativeRequestId: 'native-92' };
    let finishOld: ((succeeded: boolean) => void) | undefined;
    let finishNew: ((succeeded: boolean) => void) | undefined;
    const oldReply = new Promise<boolean>(resolve => { finishOld = resolve; });
    const newReply = new Promise<boolean>(resolve => { finishNew = resolve; });
    vi.spyOn(workspace['chat'], 'refresh')
      .mockImplementationOnce(() => oldReply)
      .mockImplementationOnce(() => newReply);
    const opener = document.createElement('button');
    workspace['openToolDetails'](record, opener);
    workspace['closeToolDetails']();
    workspace['openToolDetails'](record, opener);
    expect(workspace['nativeDetailState']()).toBe('loading');

    if (!finishOld || !finishNew) throw new Error('Detail replies were not held');
    if (order === 'old first') {
      finishOld(false);
      await oldReply;
      await Promise.resolve();
      expect(workspace['nativeDetailState']()).toBe('loading');
      finishNew(true);
    } else {
      finishNew(true);
      await vi.waitFor(() => expect(workspace['nativeDetailState']()).toBe('ready'));
      finishOld(false);
      await oldReply;
      await Promise.resolve();
    }
    await vi.waitFor(() => expect(workspace['nativeDetailState']()).toBe('ready'));
    context.fixture.destroy();
  },
);

it('expands tool details from the line and focuses the line from Activity', async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const capture = await createCaptureWorkspace(toolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine) throw new Error('Missing tool line');
  Object.defineProperty(toolLine, 'getClientRects', {
    value: () => [{ width: 100, height: 44 }],
  });

  capture.fixture.componentInstance['jumpToTool']('command');
  capture.fixture.detectChanges();
  expect(document.activeElement).toBe(toolLine);
  expect(toolLine.closest('.message')?.classList.contains('highlighted')).toBe(true);

  toolLine.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  const details = capture.root.querySelector('.tool-details');
  expect(toolLine.getAttribute('aria-expanded')).toBe('true');
  expect(details?.id).toBe(toolLine.getAttribute('aria-controls'));
  expect(details?.querySelector('dd')?.textContent).toBe('Failed (exit code 1)');
  expect(details?.textContent).toContain('4 Oct 2026, 10:01 UTC');
  expect(details?.textContent).toContain('Technical reference');
  expect(details?.textContent).toContain('Not available yet');
  expect(details?.textContent).toContain('Sanitised');
  expect(capture.root.querySelector('oc-hinge-drawer[open]')).toBeNull();
  toolLine.click();
  capture.fixture.detectChanges();
  expect(toolLine.getAttribute('aria-expanded')).toBe('false');
  expect(capture.root.querySelector<HTMLElement>('.tool-details')?.hidden).toBe(true);
  expect(document.activeElement).toBe(toolLine);
});

it('keeps a direct ordinary tool call out of the native details drawer', async () => {
  const capture = await createCaptureWorkspace(toolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine) throw new Error('Missing tool line');
  const commandRecord = capture.fixture.componentInstance['activity']()[0];
  if (!commandRecord) throw new Error('Missing command record');
  capture.fixture.componentInstance['openToolDetails'](commandRecord, toolLine);
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['toolDetails']()).toBeUndefined();
});

it('shows the recorded native refusal and keeps its safe details after a failed read', async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const rows = [
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-16T10:00:00Z', data: { text: 'Help with a file', authorId: 'me' } },
    { id: 'refused', position: 2, type: 'agent.native_consent_refused',
      time: '2026-10-16T10:00:01Z', data: { turnId: 'message', conversationId: 'chat',
        nativeRequestId: 'native-92', serverName: '<Files server>',
        reason: 'unsupported_native_consent' } },
  ];
  const incompleteApproval: ApprovalCard = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-16T10:32:00Z', state: 'requested', stepUp: false,
    canDecide: false, canApprove: false, canDeny: true, missingFields: ['orderId'],
    review: { action: 'Change order note', tool: 'update_note', target: '',
      data: '{}', destination: 'Files server', account: 'No account needed',
      consequence: 'Changes the draft note.' },
  };
  const context = await createCaptureWorkspace(rows, [incompleteApproval]);
  const line = context.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!line) throw new Error('Missing native refusal line');
  expect(line.textContent).toContain('native-92');
  expect(line.textContent).toContain('<Files server>');
  expect(line.getAttribute('aria-expanded')).toBeNull();
  expect(line.getAttribute('aria-controls')).toBeNull();
  expect(context.root.querySelector('.tool-details')).toBeNull();
  expect(line.querySelector('files')).toBeNull();
  line.click();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  const dialogs = Array.from(context.root.querySelectorAll('oc-hinge-drawer dialog'));
  const drawer = dialogs.find(candidate => candidate.querySelector('h2')?.textContent
    === 'Unsupported native consent');
  expect(drawer?.textContent).toContain('No gateway permission was granted');
  expect(drawer?.textContent).toContain('native-92');
  expect(drawer?.textContent).not.toContain('Call status');
  context.fixture.componentInstance['closeToolDetails']();
  context.fixture.detectChanges();
  context.setMessageStatus(503);
  line.click();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  expect(context.root.textContent).toContain('Unsupported native consent');
  expect(context.root.textContent).toContain('native-92');
  expect(context.root.textContent).toContain('Saved details could not be refreshed');
  expect(context.root.textContent).toContain('orderId');
  context.denyFeedRead();
  await context.fixture.componentInstance['chat'].refresh();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  expect(context.root.textContent).not.toContain('native-92');
  expect(context.root.textContent).not.toContain('orderId');
  expect(context.root.textContent).not.toContain('No gateway permission was granted');
  sendConversationRow(context.socket, rows[1]!);
  context.fixture.detectChanges();
  expect(context.root.textContent).not.toContain('native-92');
  expect(context.root.textContent).not.toContain('orderId');
  context.fixture.destroy();
});

it('updates open inline tool details when its finish event arrives', async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const capture = await createCaptureWorkspace(runningToolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine) throw new Error('Missing running tool line');
  toolLine.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.textContent).toContain('Running · The call has not finished.');

  const finishedRow = { id: 'finished', position: 3, type: 'agent.tool_call_finished',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: 'completed', durationMs: 240 } };
  sendConversationRow(capture.socket, finishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  expect(capture.root.querySelector('.tool-line')?.textContent).toContain('read_order · Completed');
  expect(capture.root.textContent).not.toContain('Running · The call has not finished.');
  expect(capture.root.querySelector('.tool-details')?.textContent).toContain('Call completed');
  capture.fixture.destroy();
});

it('shows an unconfirmed tool when its turn ends without a finish report', async () => {
  const capture = await createCaptureWorkspace(runningToolRows());
  const endedRow = { id: 'ended', position: 3, type: 'agent.turn_failed',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', reason: 'computer_lost' } };
  sendConversationRow(capture.socket, endedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  const toolLine = capture.root.querySelector('.tool-line');
  expect(toolLine?.textContent).toContain('read_order · Unconfirmed');
  expect(toolLine?.textContent).not.toContain('Running');
  capture.fixture.destroy();
});

it('refreshes unavailable stop details once when queued work gets its end report', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const initialFetch = globalThis.fetch;
  let budgetReads = 0;
  function budgetStopFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.includes('/budget-stops?')) return initialFetch(input, init);
    budgetReads += 1;
    if (budgetReads === 1) return Promise.resolve(new Response('{}', { status: 503 }));
    const details = {
      status: 'stopped', stopId: 'fixture-stop', calls: [],
      reasons: [{ scope: 'paying_group', period: 'monthly', cause: 'bound_refused',
        resetAt: '2026-11-01T00:00:00Z', remedy: 'ask_admin_or_wait' }],
      work: [{ turnId: 'message', execution: 'ended' }],
      positions: { stop: 2, turn: 3, conversation: 4, computer: 5, budget: 6 },
    };
    return Promise.resolve(new Response(JSON.stringify(details)));
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(budgetStopFetch);

  const stopRequested = { id: 'stop-requested', position: 2,
    type: 'agent.turn_stop_requested', time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message', reason: 'budget' } };
  sendConversationRow(capture.socket, stopRequested);
  await vi.waitFor(() => expect(capture.root.textContent).toContain('Stop details unavailable'));
  expect(budgetReads).toBe(1);

  const ended = { id: 'turn-ended', position: 3, type: 'agent.turn_failed',
    time: '2026-10-04T10:00:03Z', data: { turnId: 'message' } };
  sendConversationRow(capture.socket, ended);
  await vi.waitFor(() => expect(budgetReads).toBe(2));
  await vi.waitFor(() => expect(capture.root.textContent).toContain('Group monthly limit reached'));
  expect(capture.root.textContent).not.toContain('Stop details unavailable');
  expect(capture.fixture.componentInstance['chat'].turns().at(-1)?.endedAt)
    .toBe('2026-10-04T10:00:02Z');
  capture.fixture.destroy();
});

it('shows stopping until the server ends the turn and keeps later tool reports', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const deltaRow = { id: 'delta', position: 2, type: 'agent.message_delta',
    time: '2026-10-04T10:00:01Z', data: { turnId: 'message', messageId: 'reply', text: 'Working' } };
  sendConversationRow(capture.socket, deltaRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();

  capture.root.querySelector<HTMLButtonElement>('.writing button')?.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.textContent).toContain('Stopping…');
  expect(capture.root.textContent).not.toContain('Stopped · partial reply kept');
  expect(capture.root.querySelector('oc-chat-composer .stop')).toBeNull();
  expect(capture.root.querySelector('oc-chat-composer .send')).toBeNull();
  expect(capture.root.querySelector('.turn-status')?.textContent).toContain('Stopping…');
  expect(capture.root.querySelector('oc-chat-composer')?.textContent).toContain('Stopping…');

  const stopRequested = { id: 'stop-requested', position: 3,
    type: 'agent.turn_stop_requested', time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message' } };
  sendConversationRow(capture.socket, stopRequested);
  const toolStarted = { id: 'tool-started', position: 4, type: 'agent.tool_call_started',
    time: '2026-10-04T10:00:03Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order' } };
  sendConversationRow(capture.socket, toolStarted);
  const toolFinished = { id: 'tool-finished', position: 5, type: 'agent.tool_call_finished',
    time: '2026-10-04T10:00:04Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: 'completed' } };
  sendConversationRow(capture.socket, toolFinished);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.textContent).toContain('Stopping…');
  expect(capture.root.querySelector('.tool-line')?.textContent)
    .toContain('read_order · Completed');
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 1 completed.');

  const ended = { id: 'turn-ended', position: 6, type: 'agent.turn_failed',
    time: '2026-10-04T10:00:05Z',
    data: { turnId: 'message', reason: 'stop_interrupted' } };
  sendConversationRow(capture.socket, ended);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.textContent).toContain('Stopped · partial reply kept');
  expect(capture.root.textContent).not.toContain('Stopping…');
  capture.fixture.destroy();
});

async function checksMaintenanceNotice(sessionKind: 'personal' | 'team') {
  const message = { id: 'message', position: 1, type: 'message.posted',
    time: '2026-10-04T10:00:00Z', data: { text: 'Hello', authorId: 'me' } };
  const assistantKind = sessionKind === 'team' ? 'team' : undefined;
  const capture = await createCaptureWorkspace(
    [message], [], assistantKind, 'starting', undefined, false);
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.waitSeconds.set(14);
    capture.fixture.detectChanges();
    expect(capture.root.querySelector('.connection-strip')?.textContent)
      .toContain('Starting your computer');

    chat.waitSeconds.set(15);
    capture.fixture.detectChanges();
    const notice = capture.root.querySelector('.connection-strip');
    expect(notice?.textContent).toContain(
      'The assistant service is waiting for maintenance. Your message is saved and will run afterwards.');
    expect(notice?.querySelector('small')).toBeNull();

    const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
      type: 'ready', position: 1, generation: 1, computerState: 'starting',
      dispatcherReady: true };
    capture.socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify(ready),
    }));
    capture.fixture.detectChanges();
    expect(notice?.textContent).toContain('Starting your computer');

    capture.socket.onopen?.(new Event('open'));
    capture.socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ ...ready, computerState: 'ready' }),
    }));
    capture.fixture.detectChanges();
    expect(capture.root.querySelector('.connection-strip')).toBeNull();
  } finally {
    capture.fixture.destroy();
  }
}

it.each(['personal', 'team'] as const)(
  'explains a long dispatcher wait and returns to the start notice for %s sessions',
  checksMaintenanceNotice,
);

it('shows Stop not confirmed after a queued cancellation timeout without ending the turn', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ], [], undefined, 'starting');
  vi.useFakeTimers();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    await chat.stop();
    const stopRequested = { id: 'stop-requested', position: 3,
      type: 'agent.turn_stop_requested', time: '2026-10-04T10:00:02Z',
      data: { turnId: 'message' } };
    sendConversationRow(capture.socket, stopRequested);

    await vi.advanceTimersByTimeAsync(10_000);
    capture.fixture.detectChanges();

    expect(chat.turns().at(-1)?.state).toBe('working');
    expect(capture.root.textContent).toContain('Stop not confirmed');
    expect(capture.root.textContent).not.toContain('Stopped · partial reply kept');
    expect(capture.root.querySelector('oc-chat-composer .stop')).not.toBeNull();

    const ended = { id: 'turn-ended', position: 4, type: 'agent.turn_failed',
      time: '2026-10-04T10:00:05Z',
      data: { turnId: 'message', reason: 'stop_interrupted' } };
    sendConversationRow(capture.socket, ended);
    capture.fixture.detectChanges();
    expect(chat.turns().at(-1)?.state).toBe('stopped');
    expect(capture.root.textContent).toContain('Stopped · partial reply kept');
    expect(capture.root.textContent).not.toContain('Stop not confirmed');
  } finally {
    vi.useRealTimers();
    capture.fixture.destroy();
  }
});

it('shows a saved stop request as active after the workspace reloads', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
    { id: 'stop-requested', position: 3, type: 'agent.turn_stop_requested',
      time: '2026-10-04T10:00:02Z', data: { turnId: 'message' } },
  ]);

  expect(capture.root.textContent).not.toContain('Stopping…');
  expect(capture.root.querySelector('oc-chat-composer .stop')).not.toBeNull();
  expect(capture.fixture.componentInstance['chat'].turns().at(-1)?.state).toBe('working');
  capture.fixture.destroy();
});

it('does not send Stop for a completed turn', async () => {
  const completedCapture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'ended', position: 2, type: 'agent.turn_completed',
      time: '2026-10-04T10:00:01Z', data: { turnId: 'message' } },
  ]);
  const completedChat = completedCapture.fixture.componentInstance['chat'];
  await completedChat.stop();
  expect(completedCapture.postBodies.filter(isStopBody)).toHaveLength(0);
  completedCapture.fixture.destroy();
});

it('does not reopen a completed turn after a delayed Stop reply', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  let resolveStopResponse: (response: Response) => void = () => undefined;
  const delayedStopResponse = new Promise<Response>(resolve => {
    resolveStopResponse = resolve;
  });
  capture.setStopResponse(delayedStopResponse);
  const chat = capture.fixture.componentInstance['chat'];
  const stopRequest = chat.stop();
  sendConversationRow(capture.socket, { id: 'ended', position: 3,
    type: 'agent.turn_completed', time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message' } });
  capture.fixture.detectChanges();
  expect(chat.turns().at(-1)?.state).toBe('done');

  resolveStopResponse(appendedChatResponse(3));
  await stopRequest;
  capture.fixture.detectChanges();

  expect(chat.turns().at(-1)?.state).toBe('done');
  expect(capture.root.textContent).toContain('Done');
  expect(capture.root.textContent).not.toContain('Stopping…');
  capture.fixture.destroy();
});

it('restores Stop when the stop request was not saved', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  capture.setMessageStatus(409);
  const chat = capture.fixture.componentInstance['chat'];

  await chat.stop();
  capture.fixture.detectChanges();

  expect(capture.postBodies.filter(isStopBody)).toHaveLength(3);
  expect(chat.turns().at(-1)?.state).toBe('working');
  expect(capture.root.textContent).toContain('Stop not confirmed');
  expect(capture.root.querySelector('oc-chat-composer .stop')).not.toBeNull();
  const firstStopId = stopCommandId(capture.postBodies.filter(isStopBody)[0]);
  expect(capture.calls).toContain(`GET /api/conversations/chat/changes/${firstStopId}`);

  await chat.stop();
  const stopIds = capture.postBodies.filter(isStopBody).map(stopCommandId);
  expect(stopIds).toHaveLength(6);
  expect(new Set(stopIds).size).toBe(2);
  capture.fixture.destroy();
});

it('does not restore Stopping when the stop reply arrives after its timeout', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: 'agent.message_delta',
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  let resolveStopResponse: (response: Response) => void = () => undefined;
  const delayedStopResponse = new Promise<Response>(resolve => {
    resolveStopResponse = resolve;
  });
  capture.setStopResponse(delayedStopResponse);
  vi.useFakeTimers();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    const stopRequest = chat.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain('Stop not confirmed');
    const retryButton = capture.root.querySelector<HTMLButtonElement>(
      'oc-chat-composer .stop');
    expect(retryButton?.disabled).toBe(false);

    resolveStopResponse(appendedChatResponse(3));
    await stopRequest;
    capture.fixture.detectChanges();

    expect(chat.turns().at(-1)?.state).toBe('working');
    expect(capture.root.textContent).toContain('Stop not confirmed');
    expect(capture.root.textContent).not.toContain('Stopping…');
  } finally {
    vi.useRealTimers();
    capture.fixture.destroy();
  }
});

it('keeps replacement subscription replay quiet until its ready message', async () => {
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();
  expect(chat['history']['conversationReady']).toBe(true);

  chat.newSession();
  const sent = await chat.send('Start a session');
  expect(sent).toBe(true);
  const conversationId = chat.selected();
  const messageBody = capture.postBodies.find(isMessageBody);
  if (!messageBody) throw new Error('Missing sent message command');
  const messageId = messageBody.id;
  const replayedStart = { id: 'replacement-start', position: 1,
    type: 'agent.tool_call_started', time: '2026-10-04T10:01:00Z',
    data: { turnId: messageId, callId: 'tool-call-1', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  const unsupported = {
    version: 1, topic: 'conversation', conversationId,
    type: 'row', position: 1, generation: 1, row: replayedStart,
  };
  const invalidMessage = new MessageEvent('message', { data: JSON.stringify(unsupported) });
  const warning = vi.spyOn(console, 'warn');
  capture.socket.onmessage?.(invalidMessage);
  expect(warning).toHaveBeenCalledExactlyOnceWith(
    '[websocket] received a message that did not match the known protocol');
  warning.mockRestore();
  await capture.fixture.whenStable();
  expect(chat.rows()).not.toContainEqual(replayedStart);
  expect(chat.announcement()).toBe('');

  sendConversationRow(capture.socket, replayedStart, conversationId);
  await capture.fixture.whenStable();
  expect(chat.rows()).toContainEqual(replayedStart);
  expect(chat['history']['conversationReady']).toBe(false);
  expect(chat.announcement()).toBe('');
  sendConversationReady(capture.socket, conversationId, 1);
  await capture.fixture.whenStable();
  expect(chat['history']['conversationReady']).toBe(true);
  expect(chat.announcement()).toBe('');
  capture.fixture.destroy();
});

it('does not send a message while an uploaded file awaits delivery', async () => {
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  const file = new File(['contents'], 'ready.txt');
  const pending = chat.uploadBatch.start(file, 'chat', 'ready-key');
  if (!pending) throw new Error('Missing upload');
  chat.uploadBatch.confirmed('ready-file');

  const sent = await chat.send('Send with the file');

  expect(sent).toBe(false);
  expect(capture.postBodies.filter(isMessageBody)).toEqual([]);
  capture.fixture.destroy();
});

async function waitsForUploadBatch()
{
  const upload = vi.spyOn(ChatSession.prototype, 'upload');
  upload.mockResolvedValue(undefined);
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  const batch = chat.uploadBatch;
  try
  {
    const selected = [new File(['contents'], 'selected.txt')];
    const sending = batch.send(selected);
    const chips = batch.chips();
    const first = chips[0];
    if (!first)
      throw new Error('Expected a queued attachment');
    batch.remove(first.key);
    const queued = batch.hasQueued();
    const running = batch.batchRunning();
    assert.isFalse(queued);
    assert.isTrue(running);
    const sent = await chat.send('Wait for the whole batch');
    await sending;

    const messages = capture.postBodies.filter(isMessageBody);
    assert.isFalse(sent);
    assert.isEmpty(messages);
  }
  finally
  {
    upload.mockRestore();
    capture.fixture.destroy();
  }
}

it('does not send a message between files in an upload batch', waitsForUploadBatch);

it('announces each live tool transition once and stays quiet during history replay', async () => {
  const rows = [
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ];
  const capture = await createCaptureWorkspace(rows);
  const statusRegion = capture.root.querySelector<HTMLElement>(
    '.main > .sr-only[role="status"][aria-live="polite"]',
  );
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');
  expect(statusRegion).not.toBeNull();
  if (!statusRegion) throw new Error('Missing polite conversation status');
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();

  const startedRow = { id: 'started', position: 2, type: 'agent.tool_call_started',
    time: '2026-10-04T10:01:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order' } };
  sendConversationRow(capture.socket, startedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(statusRegion.textContent).toContain('read_order call 1 started.');

  const streamedRow = { id: 'delta', position: 3, type: 'agent.message_delta',
    time: '2026-10-04T10:01:30Z', data: { turnId: 'message', messageId: 'reply', text: 'Still working.' } };
  sendConversationRow(capture.socket, streamedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 1 started.');

  const secondStartRow = { id: 'started-again', position: 4,
    type: 'agent.tool_call_started', time: '2026-10-04T10:01:40Z',
    data: { turnId: 'message', callId: 'tool-call-2', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  sendConversationRow(capture.socket, secondStartRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 2 started.');

  sendConversationRow(capture.socket, startedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 2 started.');

  const finishedRow = { id: 'finished', position: 5, type: 'agent.tool_call_finished',
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: 'completed' } };
  sendConversationRow(capture.socket, finishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(statusRegion.textContent).toContain('read_order call 1 completed.');
  expect(capture.root.querySelectorAll('.main > .sr-only[role="status"][aria-live="polite"]'))
    .toHaveLength(1);

  const secondFinishedRow = { id: 'finished-again', position: 6,
    type: 'agent.tool_call_finished', time: '2026-10-04T10:02:30Z',
    data: { turnId: 'message', callId: 'tool-call-2', serverId: 'fixture-erp',
      toolName: 'read_order', status: 'completed' } };
  sendConversationRow(capture.socket, secondFinishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(statusRegion.textContent).toContain('read_order call 2 completed.');

  const endedRow = { id: 'ended', position: 7, type: 'agent.turn_failed',
    time: '2026-10-04T10:03:00Z', data: { turnId: 'message', reason: 'computer_lost' } };
  sendConversationRow(capture.socket, endedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  const lateFinishRow = { id: 'late-finish', position: 8,
    type: 'agent.tool_call_finished', time: '2026-10-04T10:04:00Z',
    data: { turnId: 'message', callId: 'tool-call-1', toolName: 'read_order',
      status: 'completed' } };
  sendConversationRow(capture.socket, lateFinishRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 2 completed.');
  capture.fixture.destroy();
});

it('does not announce tool rows replayed before the socket is ready', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: 'message.posted',
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const replayedStart = { id: 'replayed-start', position: 2,
    type: 'agent.tool_call_started', time: '2026-10-04T10:00:01Z',
    data: { turnId: 'message', callId: 'tool-call-1', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  sendConversationRow(capture.socket, replayedStart);
  await capture.fixture.whenStable();
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');

  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');

  const liveStart = { ...replayedStart, id: 'live-start', position: 3,
    data: { ...replayedStart.data, callId: 'tool-call-2' } };
  sendConversationRow(capture.socket, liveStart);
  await capture.fixture.whenStable();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toBe('read_order call 2 started.');
  capture.fixture.destroy();
});

function isStopBody(value: WorkspacePost)
{
  return 'stopTurnId' in value;
}

function stopCommandId(value: WorkspacePost | undefined): string
{
  if (!value || !isStopBody(value))
    throw new Error('No stop request was sent');
  return value.id;
}

function isMessageBody(value: WorkspacePost)
{
  return 'text' in value;
}

it('announces one recovery after the socket reconnects and its conversation is ready', async () => {
  const capture = await createCaptureWorkspace();
  const field = capture.root.querySelector<HTMLTextAreaElement>('textarea');
  field?.focus();
  const originalOpen = capture.socket.onopen;
  originalOpen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close'));
  await vi.waitFor(() => expect(capture.socket.onopen).not.toBe(originalOpen));
  capture.socket.onopen?.(new Event('open'));

  const readyMessage = {
    version: 1,
    topic: 'conversation',
    conversationId: 'chat',
    type: 'ready',
    position: 0,
    generation: 1,
    computerState: 'ready',
  };
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify(readyMessage),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  const reconnected = capture.root.querySelector('.reconnected-line');
  expect(reconnected?.textContent).toContain('Reconnected at');
  expect(capture.root.querySelectorAll('.reconnected-line')).toHaveLength(1);
  expect(capture.fixture.componentInstance['chat'].announcement()).toMatch(/Reconnected at/);
  expect(document.activeElement).toBe(field);

  capture.fixture.componentInstance['chat'].announcement.set('');
  capture.fixture.componentInstance['chat'].reconnectedAt.set('');
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify({ ...readyMessage, computerState: 'starting' }),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  expect(capture.root.querySelector('.reconnected-line')).toBeNull();
  expect(capture.fixture.componentInstance['chat'].reconnectedAt()).toBe('');
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');

  capture.socket.onclose?.(new CloseEvent('close'));
  const previousOpen = capture.socket.onopen;
  await vi.waitFor(() => expect(capture.socket.onopen).not.toBe(previousOpen));
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify(readyMessage),
  }));
  await capture.fixture.whenStable();
  expect(capture.fixture.componentInstance['chat'].announcement())
    .toMatch(/Reconnected again at/);
});

it('does not announce a reconnect that started in the conversation being left', async () => {
  const capture = await createCaptureWorkspace();
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close'));
  await capture.fixture.whenStable();

  await capture.fixture.componentInstance['chat'].select('other');
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify({
      version: 1,
      topic: 'conversation',
      conversationId: 'other',
      type: 'ready',
      position: 0,
      generation: 1,
      computerState: 'ready',
    }),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  expect(capture.root.querySelector('.reconnected-line')).toBeNull();
  expect(capture.fixture.componentInstance['chat'].reconnectedAt()).toBe('');
  expect(capture.fixture.componentInstance['chat'].announcement()).toBe('');
});

/** A delayed detail check must not restore the request or query after losing access. */
async function revokeDuringDetailRefresh(): Promise<void>
{
  const rows = nativeRefusalRows('native-private');
  const { fixture, root, socket } = await createCaptureWorkspace(rows);
  const workspace = fixture.componentInstance;
  let complete!: (success: boolean) => void;

  /** Hold the history response while the member is signed out. */
  function hold(resolve: typeof complete): void
  {
    complete = resolve;
  }

  const pending = new Promise<boolean>(hold);
  const refresh = vi.spyOn(workspace['chat'], 'refresh');
  refresh.mockReturnValueOnce(pending);
  const input = root.querySelector<HTMLInputElement>('#session-search');
  const line = root.querySelector<HTMLButtonElement>('.tool-line');
  if (!input || !line)
    throw new Error('Expected session search and a native refusal');

  input.value = 'private query';
  input.dispatchEvent(new Event('input'));
  line.click();
  fixture.detectChanges();
  expect(refresh).toHaveBeenCalledOnce();
  expect(root.textContent).toContain('Checking saved details');
  expect(root.textContent).toContain('native-private');
  expect(input.value).toBe('private query');

  socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  fixture.detectChanges();
  expect(workspace['chat'].denied()).toBe(true);
  expect(workspace['toolDetails']()).toBeUndefined();
  expect(input.value).toBe('');
  complete(false);
  await pending;
  await fixture.whenStable();
  expect(workspace['nativeDetailState']()).toBe('ready');
  expect(root.textContent).not.toContain('native-private');
  expect(root.textContent).not.toContain('Saved details could not be refreshed');
}

it('clears native details and session search before a late refusal', revokeDuringDetailRefresh);
