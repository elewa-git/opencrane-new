import { assert } from 'vitest';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { chatRowSchema } from '@opencrane/protocol-chat-feed';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import type { ToolActivityRecord } from '../../../../../../state/conversations/turns/chat-state.types';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';
import { useWorkspaceClock } from '../../../../../../test/support/conversations/workspace/workspace-clock';
import type { WorkspacePost } from '../../../../../../test/support/conversations/workspace/workspace-capture.types';
import { closePanelDialog, openPanelDialog } from '../../../../../../test/support/dialog-fixture';
import { appendedChatResponse } from '../../../../../../test/support/conversations/workspace-message';
import {
  installWorkspaceBrowser, createCaptureWorkspace, sendConversationRow, toolRows,
  runningToolRows, sendConversationReady,
} from '../../../../../../test/support/conversations/workspace/workspace-capture';

const wire = {
  commandRan: 'agent.command_ran',
  posted: 'message.posted',
  nativeRefusal: 'agent.native_consent_refused',
  unsupportedConsent: 'unsupported_native_consent',
  nativeTitle: 'Unsupported native consent',
  requested: 'requested',
  actionLabel: 'Change order note',
  toolStart: 'agent.tool_call_started',
  toolFinish: 'agent.tool_call_finished',
  completed: 'completed',
  turnFailed: 'agent.turn_failed',
  lostComputer: 'computer_lost',
  stopped: 'stopped',
  payingGroup: 'paying_group',
  stopRequested: 'agent.turn_stop_requested',
  budget: 'budget',
  messageDelta: 'agent.message_delta',
  interrupted: 'stop_interrupted',
  personal: 'personal',
  team: 'team',
  ready: 'ready',
  starting: 'starting',
  turnComplete: 'agent.turn_completed',
  row: 'row',
} as const;

installWorkspaceBrowser();

function latestTurn(chat: ChatSessionStore)
{
  const turns = chat.turns();
  return turns.at(-1);
}

async function ordersToolActivity(): Promise<void>
{
  const rows = toolRows();
  rows.push({ id: 'newer-command', position: 3, type: wire.commandRan,
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', exitCode: 0,
      activityLabel: 'Listed files' } });
  const capture = await createCaptureWorkspace(rows);
  function recordId(record: ToolActivityRecord): string
  {
    return record.id;
  }
  function lineId(line: Element): string
  {
    return line.id;
  }
  const activity = capture.fixture.componentInstance['activity']();
  const activityIds = activity.map(recordId);
  assert.deepEqual(activityIds, ['newer-command', 'command']);
  const transcriptLines = [...capture.root.querySelectorAll('.tool-line')];
  const transcriptIds = transcriptLines.map(lineId);
  assert.deepEqual(transcriptIds, ['tool-command', 'tool-newer-command']);
  capture.fixture.destroy();
}
it('shows newest activity first while keeping transcript lines in saved order',
  ordersToolActivity);

async function hidesCommandUntilExpanded(): Promise<void>
{
  const rows = toolRows();
  rows.push({ id: 'masked', position: 3, type: wire.commandRan,
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', exitCode: 0,
      activityLabel: 'Searched files', preview: 'rg ••• •••' } });
  const capture = await createCaptureWorkspace(rows);
  try {
    const tabs = [...capture.root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    function labelledActivity(tab: HTMLButtonElement)
    {
      return tab.textContent?.includes('Activity');
    }
    const activityTab = tabs.find(labelledActivity);
    activityTab?.click();
    capture.fixture.detectChanges();
    const panel = capture.root.querySelector('[aria-label="Activity"]');
    assert.notInclude(panel?.textContent, 'rg ••• •••');
    const button = panel?.querySelector<HTMLButtonElement>('.activity-row');
    button?.click();
    capture.fixture.detectChanges();
    assert.include(panel?.querySelector('.activity-preview')?.textContent, 'rg ••• •••');
    assert.strictEqual(panel?.querySelectorAll('.activity-preview').length, 1);
  } finally {
    capture.fixture.destroy();
  }
}
it('shows a masked command in Activity only after a member expands its row',
  hidesCommandUntilExpanded);

/** Include the server name required by Protocol so the refusal reaches the transcript. */
function nativeRefusalRows(nativeRequestId: string)
{
  const message = chatRowSchema.parse({
    id: 'message', position: 1, type: wire.posted,
    time: '2026-10-16T10:00:00Z', data: { text: 'Help', authorId: 'me' },
  });
  const refusal = chatRowSchema.parse({
    id: 'refused', position: 2, type: wire.nativeRefusal,
    time: '2026-10-16T10:00:01Z', data: {
      turnId: 'message', conversationId: 'chat', serverName: 'Files server',
      nativeRequestId, reason: wire.unsupportedConsent,
    },
  });
  return [message, refusal];
}

/** Hold each history refresh until the test chooses whether it succeeded. */
function heldRefresh()
{
  let resolve: (succeeded: boolean) => void = unexpected;
  function unexpected(): void
  {
    throw new Error('History refresh was not held');
  }
  function hold(reply: typeof resolve): void
  {
    resolve = reply;
  }
  const promise = new Promise<boolean>(hold);
  return { promise, resolve };
}

const detailOrder = ['old first', 'new first'] as const;

async function ignoresOldDetails(order: typeof detailOrder[number])
{
  const rows = nativeRefusalRows('native-92');
  const context = await createCaptureWorkspace(rows);
  const workspace = context.fixture.componentInstance;
  assert.strictEqual(workspace['activity']()[0]?.nativeRequestId, 'native-92');
  const record = { id: 'refused', label: wire.nativeTitle, detail: '',
    failed: true, time: '2026-10-16T10:00:01Z', nativeRequestId: 'native-92' };
  const first = heldRefresh();
  const second = heldRefresh();
  const refresh = vi.spyOn(workspace['chat'], 'refresh');
  refresh.mockReturnValueOnce(first.promise);
  refresh.mockReturnValueOnce(second.promise);

  function detailsReady()
  {
    assert.strictEqual(workspace['nativeDetailState'](), wire.ready);
  }
  const opener = document.createElement('button');
  workspace['openToolDetails'](record, opener);
  workspace['closeToolDetails']();
  workspace['openToolDetails'](record, opener);
  assert.strictEqual(workspace['nativeDetailState'](), 'loading');

  if (order === detailOrder[0]) {
    first.resolve(false);
    await first.promise;
    await Promise.resolve();
    assert.strictEqual(workspace['nativeDetailState'](), 'loading');
    second.resolve(true);
  } else {
    second.resolve(true);
    await vi.waitFor(detailsReady);
    first.resolve(false);
    await first.promise;
    await Promise.resolve();
  }
  await vi.waitFor(detailsReady);
  context.fixture.destroy();
}

it.each(detailOrder)(
  'ignores an old native detail reply after the same drawer reopens: %s',
  ignoresOldDetails,
);

async function focusesInlineTool(): Promise<void>
{
  HTMLElement.prototype.scrollIntoView = vi.fn();
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const capture = await createCaptureWorkspace(toolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine)
    throw new Error('Missing tool line');
  function lineBounds()
  {
    return [{ width: 100, height: 44 }];
  }
  Object.defineProperty(toolLine, 'getClientRects', { value: lineBounds });

  capture.fixture.componentInstance['jumpToTool']('command');
  capture.fixture.detectChanges();
  assert.strictEqual(document.activeElement, toolLine);
  const message = toolLine.closest('.message');
  assert.strictEqual(message?.classList.contains('highlighted'), true);

  toolLine.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  const details = capture.root.querySelector('.tool-details');
  assert.strictEqual(toolLine.getAttribute('aria-expanded'), 'true');
  assert.strictEqual(details?.id, toolLine.getAttribute('aria-controls'));
  assert.strictEqual(details?.querySelector('dd')?.textContent, 'Failed (exit code 1)');
  assert.include(details?.textContent, '4 Oct 2026, 10:01 UTC');
  assert.include(details?.textContent, 'Technical reference');
  assert.include(details?.textContent, 'Not available yet');
  assert.include(details?.textContent, 'Sanitised');
  assert.isNull(capture.root.querySelector('oc-hinge-drawer[open]'));
  toolLine.click();
  capture.fixture.detectChanges();
  assert.strictEqual(toolLine.getAttribute('aria-expanded'), 'false');
  assert.strictEqual(capture.root.querySelector<HTMLElement>('.tool-details')?.hidden, true);
  assert.strictEqual(document.activeElement, toolLine);
}
it('expands tool details from the line and focuses the line from Activity',
  focusesInlineTool);

async function keepsOrdinaryToolsInline(): Promise<void>
{
  const capture = await createCaptureWorkspace(toolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine)
    throw new Error('Missing tool line');
  const commandRecord = capture.fixture.componentInstance['activity']()[0];
  if (!commandRecord)
    throw new Error('Missing command record');
  capture.fixture.componentInstance['openToolDetails'](commandRecord, toolLine);
  capture.fixture.detectChanges();
  assert.isUndefined(capture.fixture.componentInstance['toolDetails']());
}
it('keeps a direct ordinary tool call out of the native details drawer',
  keepsOrdinaryToolsInline);

async function keepsRefusalDetails(): Promise<void>
{
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const rows = [
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-16T10:00:00Z', data: { text: 'Help with a file', authorId: 'me' } },
    { id: 'refused', position: 2, type: wire.nativeRefusal,
      time: '2026-10-16T10:00:01Z', data: { turnId: 'message', conversationId: 'chat',
        nativeRequestId: 'native-92', serverName: '<Files server>',
        reason: wire.unsupportedConsent } },
  ];
  const incompleteApproval: ApprovalCard = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-16T10:32:00Z', state: wire.requested, stepUp: false,
    canDecide: false, canApprove: false, canDeny: true, missingFields: ['orderId'],
    review: { action: wire.actionLabel, tool: 'update_note', target: '',
      data: '{}', destination: 'Files server', account: 'No account needed',
      consequence: 'Changes the draft note.' },
  };
  const context = await createCaptureWorkspace(rows, [incompleteApproval]);
  const line = context.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!line)
    throw new Error('Missing native refusal line');
  assert.include(line.textContent, 'native-92');
  assert.include(line.textContent, '<Files server>');
  assert.isNull(line.getAttribute('aria-expanded'));
  assert.isNull(line.getAttribute('aria-controls'));
  assert.isNull(context.root.querySelector('.tool-details'));
  assert.isNull(line.querySelector('files'));
  line.click();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  const dialogs = Array.from(context.root.querySelectorAll('oc-hinge-drawer dialog'));
  function showsNativeRefusal(candidate: Element): boolean
  {
    return candidate.querySelector('h2')?.textContent === wire.nativeTitle;
  }
  const drawer = dialogs.find(showsNativeRefusal);
  assert.include(drawer?.textContent, 'No gateway permission was granted');
  assert.include(drawer?.textContent, 'native-92');
  assert.notInclude(drawer?.textContent, 'Call status');
  context.fixture.componentInstance['closeToolDetails']();
  context.fixture.detectChanges();
  context.setMessageStatus(503);
  line.click();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  assert.include(context.root.textContent, wire.nativeTitle);
  assert.include(context.root.textContent, 'native-92');
  assert.include(context.root.textContent, 'Saved details could not be refreshed');
  assert.include(context.root.textContent, 'orderId');
  context.denyFeedRead();
  await context.fixture.componentInstance['chat'].refresh();
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  assert.notInclude(context.root.textContent, 'native-92');
  assert.notInclude(context.root.textContent, 'orderId');
  assert.notInclude(context.root.textContent, 'No gateway permission was granted');
  sendConversationRow(context.socket, rows[1]!);
  context.fixture.detectChanges();
  assert.notInclude(context.root.textContent, 'native-92');
  assert.notInclude(context.root.textContent, 'orderId');
  context.fixture.destroy();
}
it('shows the recorded native refusal and keeps its safe details after a failed read',
  keepsRefusalDetails);

async function finishesOpenTool(): Promise<void>
{
  Object.assign(HTMLDialogElement.prototype, {
    showModal: openPanelDialog,
    close: closePanelDialog,
  });
  const capture = await createCaptureWorkspace(runningToolRows());
  const toolLine = capture.root.querySelector<HTMLButtonElement>('.tool-line');
  if (!toolLine)
    throw new Error('Missing running tool line');
  toolLine.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.include(capture.root.textContent, 'Running · The call has not finished.');

  const finishedRow = { id: 'finished', position: 3, type: wire.toolFinish,
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: wire.completed, durationMs: 240 } };
  sendConversationRow(capture.socket, finishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  assert.include(capture.root.querySelector('.tool-line')?.textContent, 'read_order · Completed');
  assert.notInclude(capture.root.textContent, 'Running · The call has not finished.');
  assert.include(capture.root.querySelector('.tool-details')?.textContent, 'Call completed');
  capture.fixture.destroy();
}
it('updates open inline tool details when its finish event arrives',
  finishesOpenTool);

async function reportsUnconfirmedTool(): Promise<void>
{
  const capture = await createCaptureWorkspace(runningToolRows());
  const endedRow = { id: 'ended', position: 3, type: wire.turnFailed,
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', reason: wire.lostComputer } };
  sendConversationRow(capture.socket, endedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  const toolLine = capture.root.querySelector('.tool-line');
  assert.include(toolLine?.textContent, 'read_order · Unconfirmed');
  assert.notInclude(toolLine?.textContent, 'Running');
  capture.fixture.destroy();
}
it('shows an unconfirmed tool when its turn ends without a finish report',
  reportsUnconfirmedTool);

async function refreshesStopDetails(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const initialFetch = globalThis.fetch;
  let budgetReads = 0;
  function budgetStopFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.includes('/budget-stops?'))
      return initialFetch(input, init);
    budgetReads += 1;
    if (budgetReads === 1)
      return Promise.resolve(new Response('{}', { status: 503 }));
    const details = {
      status: wire.stopped, stopId: 'fixture-stop', calls: [],
      reasons: [{ scope: wire.payingGroup, period: 'monthly', cause: 'bound_refused',
        resetAt: '2026-11-01T00:00:00Z', remedy: 'ask_admin_or_wait' }],
      work: [{ turnId: 'message', execution: 'ended' }],
      positions: { stop: 2, turn: 3, conversation: 4, computer: 5, budget: 6 },
    };
    return Promise.resolve(new Response(JSON.stringify(details)));
  }
  const fetcher = vi.spyOn(globalThis, 'fetch');
  fetcher.mockImplementation(budgetStopFetch);

  const stopRequested = { id: 'stop-requested', position: 2,
    type: wire.stopRequested, time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message', reason: wire.budget } };
  sendConversationRow(capture.socket, stopRequested);
  function showsReadFailure()
  {
    assert.include(capture.root.textContent, 'Stop details unavailable');
  }
  await vi.waitFor(showsReadFailure);
  assert.strictEqual(budgetReads, 1);

  const ended = { id: 'turn-ended', position: 3, type: wire.turnFailed,
    time: '2026-10-04T10:00:03Z', data: { turnId: 'message' } };
  sendConversationRow(capture.socket, ended);
  function readDetailsTwice()
  {
    assert.strictEqual(budgetReads, 2);
  }
  await vi.waitFor(readDetailsTwice);
  function showsLimit()
  {
    assert.include(capture.root.textContent, 'Group monthly limit reached');
  }
  await vi.waitFor(showsLimit);
  assert.notInclude(capture.root.textContent, 'Stop details unavailable');
  assert.strictEqual(latestTurn(capture.fixture.componentInstance['chat'])?.endedAt, '2026-10-04T10:00:02Z');
  capture.fixture.destroy();
}
it('refreshes unavailable stop details once when queued work gets its end report',
  refreshesStopDetails);

async function waitsForStopReport(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const deltaRow = { id: 'delta', position: 2, type: wire.messageDelta,
    time: '2026-10-04T10:00:01Z', data: { turnId: 'message', messageId: 'reply', text: 'Working' } };
  sendConversationRow(capture.socket, deltaRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();

  const stop = capture.root.querySelector<HTMLButtonElement>('.writing button');
  stop?.click();
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.include(capture.root.textContent, 'Stopping…');
  assert.notInclude(capture.root.textContent, 'Stopped · partial reply kept');
  assert.isNull(capture.root.querySelector('oc-chat-composer .stop'));
  assert.isNull(capture.root.querySelector('oc-chat-composer .send'));
  assert.include(capture.root.querySelector('.turn-status')?.textContent, 'Stopping…');
  assert.include(capture.root.querySelector('oc-chat-composer')?.textContent, 'Stopping…');

  const stopRequested = { id: 'stop-requested', position: 3,
    type: wire.stopRequested, time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message' } };
  sendConversationRow(capture.socket, stopRequested);
  const toolStarted = { id: 'tool-started', position: 4, type: wire.toolStart,
    time: '2026-10-04T10:00:03Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order' } };
  sendConversationRow(capture.socket, toolStarted);
  const toolFinished = { id: 'tool-finished', position: 5, type: wire.toolFinish,
    time: '2026-10-04T10:00:04Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: wire.completed } };
  sendConversationRow(capture.socket, toolFinished);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.include(capture.root.textContent, 'Stopping…');
  assert.include(capture.root.querySelector('.tool-line')?.textContent, 'read_order · Completed');
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), 'read_order call 1 completed.');

  const ended = { id: 'turn-ended', position: 6, type: wire.turnFailed,
    time: '2026-10-04T10:00:05Z',
    data: { turnId: 'message', reason: wire.interrupted } };
  sendConversationRow(capture.socket, ended);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.include(capture.root.textContent, 'Stopped · partial reply kept');
  assert.notInclude(capture.root.textContent, 'Stopping…');
  capture.fixture.destroy();
}
it('shows stopping until the server ends the turn and keeps later tool reports',
  waitsForStopReport);

async function checksMaintenanceNotice(sessionKind: typeof wire.personal | typeof wire.team)
{
  const message = { id: 'message', position: 1, type: wire.posted,
    time: '2026-10-04T10:00:00Z', data: { text: 'Hello', authorId: 'me' } };
  const assistantKind = sessionKind === wire.team ? wire.team : undefined;
  useWorkspaceClock();
  const capture = await createCaptureWorkspace(
    [message], [], assistantKind, wire.starting, undefined, false);
  try {
    await vi.advanceTimersByTimeAsync(14_000);
    capture.fixture.detectChanges();
    assert.include(capture.root.querySelector('.connection-strip')?.textContent, 'Starting your computer');

    await vi.advanceTimersByTimeAsync(1_000);
    capture.fixture.detectChanges();
    const notice = capture.root.querySelector('.connection-strip');
    assert.include(notice?.textContent, 'The assistant service is waiting for maintenance. Your message is saved and will run afterwards.');
    assert.isNull(notice?.querySelector('small'));

    const ready = { version: 1, topic: 'conversation', conversationId: 'chat',
      type: wire.ready, position: 1, generation: 1, computerState: wire.starting,
      dispatcherReady: true };
    capture.socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify(ready),
    }));
    capture.fixture.detectChanges();
    assert.include(notice?.textContent, 'Starting your computer');

    capture.socket.onopen?.(new Event('open'));
    capture.socket.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ ...ready, computerState: wire.ready }),
    }));
    capture.fixture.detectChanges();
    assert.isNull(capture.root.querySelector('.connection-strip'));
  } finally {
    capture.fixture.destroy();
    vi.useRealTimers();
  }
}

it.each([wire.personal, wire.team] as const)(
  'explains a long dispatcher wait and returns to the start notice for %s sessions',
  checksMaintenanceNotice,
);

async function showsUnconfirmedStop(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: wire.messageDelta,
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ], [], undefined, wire.starting);
  vi.useFakeTimers();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    await chat.stop();
    const stopRequested = { id: 'stop-requested', position: 3,
      type: wire.stopRequested, time: '2026-10-04T10:00:02Z',
      data: { turnId: 'message' } };
    sendConversationRow(capture.socket, stopRequested);

    await vi.advanceTimersByTimeAsync(10_000);
    capture.fixture.detectChanges();

    assert.strictEqual(latestTurn(chat)?.state, 'working');
    assert.include(capture.root.textContent, 'Stop not confirmed');
    assert.notInclude(capture.root.textContent, 'Stopped · partial reply kept');
    assert.isNotNull(capture.root.querySelector('oc-chat-composer .stop'));

    const ended = { id: 'turn-ended', position: 4, type: wire.turnFailed,
      time: '2026-10-04T10:00:05Z',
      data: { turnId: 'message', reason: wire.interrupted } };
    sendConversationRow(capture.socket, ended);
    capture.fixture.detectChanges();
    assert.strictEqual(latestTurn(chat)?.state, wire.stopped);
    assert.include(capture.root.textContent, 'Stopped · partial reply kept');
    assert.notInclude(capture.root.textContent, 'Stop not confirmed');
  } finally {
    vi.useRealTimers();
    capture.fixture.destroy();
  }
}
it('shows Stop not confirmed after a queued cancellation timeout without ending the turn',
  showsUnconfirmedStop);

async function restoresSavedStop(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: wire.messageDelta,
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
    { id: 'stop-requested', position: 3, type: wire.stopRequested,
      time: '2026-10-04T10:00:02Z', data: { turnId: 'message' } },
  ]);

  assert.notInclude(capture.root.textContent, 'Stopping…');
  assert.isNotNull(capture.root.querySelector('oc-chat-composer .stop'));
  assert.strictEqual(latestTurn(capture.fixture.componentInstance['chat'])?.state, 'working');
  capture.fixture.destroy();
}
it('shows a saved stop request as active after the workspace reloads',
  restoresSavedStop);

async function skipsCompletedStop(): Promise<void>
{
  const completedCapture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'ended', position: 2, type: wire.turnComplete,
      time: '2026-10-04T10:00:01Z', data: { turnId: 'message' } },
  ]);
  const completedChat = completedCapture.fixture.componentInstance['chat'];
  await completedChat.stop();
  assert.lengthOf(completedCapture.postBodies.filter(isStopBody), 0);
  completedCapture.fixture.destroy();
}
it('does not send Stop for a completed turn',
  skipsCompletedStop);

async function ignoresDelayedStop(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: wire.messageDelta,
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  const delayedStopResponse = deferredReply();
  capture.setStopResponse(delayedStopResponse.promise);
  const chat = capture.fixture.componentInstance['chat'];
  const stopRequest = chat.stop();
  sendConversationRow(capture.socket, { id: 'ended', position: 3,
    type: wire.turnComplete, time: '2026-10-04T10:00:02Z',
    data: { turnId: 'message' } });
  capture.fixture.detectChanges();
  assert.strictEqual(latestTurn(chat)?.state, 'done');

  delayedStopResponse.release(appendedChatResponse(3));
  await stopRequest;
  capture.fixture.detectChanges();

  assert.strictEqual(latestTurn(chat)?.state, 'done');
  assert.include(capture.root.textContent, 'Done');
  assert.notInclude(capture.root.textContent, 'Stopping…');
  capture.fixture.destroy();
}
it('does not reopen a completed turn after a delayed Stop reply',
  ignoresDelayedStop);

async function restoresUnsavedStop(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: wire.messageDelta,
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  capture.setMessageStatus(409);
  const chat = capture.fixture.componentInstance['chat'];

  await chat.stop();
  capture.fixture.detectChanges();

  assert.lengthOf(capture.postBodies.filter(isStopBody), 3);
  assert.strictEqual(latestTurn(chat)?.state, 'working');
  assert.include(capture.root.textContent, 'Stop not confirmed');
  assert.isNotNull(capture.root.querySelector('oc-chat-composer .stop'));
  const firstStopId = stopCommandId(capture.postBodies.filter(isStopBody)[0]);
  assert.include(capture.calls, `GET /api/conversations/chat/changes/${firstStopId}`);

  await chat.stop();
  const submittedStops = capture.postBodies.filter(isStopBody);
  const stopIds = submittedStops.map(stopCommandId);
  assert.lengthOf(stopIds, 6);
  assert.strictEqual(new Set(stopIds).size, 2);
  capture.fixture.destroy();
}
it('restores Stop when the stop request was not saved',
  restoresUnsavedStop);

async function ignoresStopAfterTimeout(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
    { id: 'delta', position: 2, type: wire.messageDelta,
      time: '2026-10-04T10:00:01Z',
      data: { turnId: 'message', messageId: 'reply', text: 'Working' } },
  ]);
  const delayedStopResponse = deferredReply();
  capture.setStopResponse(delayedStopResponse.promise);
  vi.useFakeTimers();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    const stopRequest = chat.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    capture.fixture.detectChanges();
    assert.include(capture.root.textContent, 'Stop not confirmed');
    const retryButton = capture.root.querySelector<HTMLButtonElement>(
      'oc-chat-composer .stop');
    assert.strictEqual(retryButton?.disabled, false);

    delayedStopResponse.release(appendedChatResponse(3));
    await stopRequest;
    capture.fixture.detectChanges();

    assert.strictEqual(latestTurn(chat)?.state, 'working');
    assert.include(capture.root.textContent, 'Stop not confirmed');
    assert.notInclude(capture.root.textContent, 'Stopping…');
  } finally {
    vi.useRealTimers();
    capture.fixture.destroy();
  }
}
it('does not restore Stopping when the stop reply arrives after its timeout',
  ignoresStopAfterTimeout);

async function waitsForReadyMessage(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();
  assert.strictEqual(chat['history']['conversationReady'], true);

  chat.newSession();
  const sent = await chat.send('Start a session');
  assert.strictEqual(sent, true);
  const conversationId = chat.selected();
  const messageBody = capture.postBodies.find(isMessageBody);
  if (!messageBody)
    throw new Error('Missing sent message command');
  const messageId = messageBody.id;
  const replayedStart = { id: 'replacement-start', position: 1,
    type: wire.toolStart, time: '2026-10-04T10:01:00Z',
    data: { turnId: messageId, callId: 'tool-call-1', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  const unsupported = {
    version: 1, topic: 'conversation', conversationId,
    type: wire.row, position: 1, generation: 1, row: replayedStart,
  };
  const invalidMessage = new MessageEvent('message', { data: JSON.stringify(unsupported) });
  const warning = vi.spyOn(console, 'warn');
  capture.socket.onmessage?.(invalidMessage);
  const notice = '[websocket] received a message that did not match the known protocol';
  assert.deepEqual(warning.mock.calls, [[notice]]);
  warning.mockRestore();
  await capture.fixture.whenStable();
  assert.notDeepInclude(chat.rows(), replayedStart);
  assert.strictEqual(chat.announcement(), '');

  sendConversationRow(capture.socket, replayedStart, conversationId);
  await capture.fixture.whenStable();
  assert.deepInclude(chat.rows(), replayedStart);
  assert.strictEqual(chat['history']['conversationReady'], false);
  assert.strictEqual(chat.announcement(), '');
  sendConversationReady(capture.socket, conversationId, 1);
  await capture.fixture.whenStable();
  assert.strictEqual(chat['history']['conversationReady'], true);
  assert.strictEqual(chat.announcement(), '');
  capture.fixture.destroy();
}
it('keeps replacement subscription replay quiet until its ready message',
  waitsForReadyMessage);

async function waitsForFileDelivery(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  const chat = capture.fixture.componentInstance['chat'];
  const file = new File(['contents'], 'ready.txt');
  const pending = chat.uploadBatch.start(file, 'chat', 'ready-key');
  if (!pending)
    throw new Error('Missing upload');
  chat.uploadBatch.confirmed('ready-file');

  const sent = await chat.send('Send with the file');

  assert.strictEqual(sent, false);
  assert.deepEqual(capture.postBodies.filter(isMessageBody), []);
  capture.fixture.destroy();
}
it('does not send a message while an uploaded file awaits delivery',
  waitsForFileDelivery);

async function waitsForUploadBatch()
{
  const upload = vi.spyOn(ChatSessionStore.prototype, 'upload');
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

async function announcesLiveTransition(): Promise<void>
{
  const rows = [
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ];
  const capture = await createCaptureWorkspace(rows);
  const statusRegion = capture.root.querySelector<HTMLElement>(
    '.main > .sr-only[role="status"][aria-live="polite"]',
  );
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), '');
  assert.isNotNull(statusRegion);
  if (!statusRegion)
    throw new Error('Missing polite conversation status');
  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();

  const startedRow = { id: 'started', position: 2, type: wire.toolStart,
    time: '2026-10-04T10:01:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order' } };
  sendConversationRow(capture.socket, startedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.include(statusRegion.textContent, 'read_order call 1 started.');

  const streamedRow = { id: 'delta', position: 3, type: wire.messageDelta,
    time: '2026-10-04T10:01:30Z', data: { turnId: 'message', messageId: 'reply', text: 'Still working.' } };
  sendConversationRow(capture.socket, streamedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), 'read_order call 1 started.');

  const secondStartRow = { id: 'started-again', position: 4,
    type: wire.toolStart, time: '2026-10-04T10:01:40Z',
    data: { turnId: 'message', callId: 'tool-call-2', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  sendConversationRow(capture.socket, secondStartRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), 'read_order call 2 started.');

  sendConversationRow(capture.socket, startedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), 'read_order call 2 started.');

  const finishedRow = { id: 'finished', position: 5, type: wire.toolFinish,
    time: '2026-10-04T10:02:00Z', data: { turnId: 'message', callId: 'tool-call-1',
      serverId: 'fixture-erp', toolName: 'read_order', status: wire.completed } };
  sendConversationRow(capture.socket, finishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.include(statusRegion.textContent, 'read_order call 1 completed.');
  assert.lengthOf(capture.root.querySelectorAll('.main > .sr-only[role="status"][aria-live="polite"]'), 1);

  const secondFinishedRow = { id: 'finished-again', position: 6,
    type: wire.toolFinish, time: '2026-10-04T10:02:30Z',
    data: { turnId: 'message', callId: 'tool-call-2', serverId: 'fixture-erp',
      toolName: 'read_order', status: wire.completed } };
  sendConversationRow(capture.socket, secondFinishedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.include(statusRegion.textContent, 'read_order call 2 completed.');

  const endedRow = { id: 'ended', position: 7, type: wire.turnFailed,
    time: '2026-10-04T10:03:00Z', data: { turnId: 'message', reason: wire.lostComputer } };
  sendConversationRow(capture.socket, endedRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  const lateFinishRow = { id: 'late-finish', position: 8,
    type: wire.toolFinish, time: '2026-10-04T10:04:00Z',
    data: { turnId: 'message', callId: 'tool-call-1', toolName: 'read_order',
      status: wire.completed } };
  sendConversationRow(capture.socket, lateFinishRow);
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), 'read_order call 2 completed.');
  capture.fixture.destroy();
}
it('does not send a message between files in an upload batch', waitsForUploadBatch);

it('announces each live tool transition once and stays quiet during history replay',
  announcesLiveTransition);

async function keepsHistoryQuiet(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'message', position: 1, type: wire.posted,
      time: '2026-10-04T10:00:00Z', data: { text: 'Read the order', authorId: 'me' } },
  ]);
  const replayedStart = { id: 'replayed-start', position: 2,
    type: wire.toolStart, time: '2026-10-04T10:00:01Z',
    data: { turnId: 'message', callId: 'tool-call-1', serverId: 'fixture-erp',
      toolName: 'read_order' } };
  sendConversationRow(capture.socket, replayedStart);
  await capture.fixture.whenStable();
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), '');

  sendConversationReady(capture.socket);
  await capture.fixture.whenStable();
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), '');

  const liveStart = { ...replayedStart, id: 'live-start', position: 3,
    data: { ...replayedStart.data, callId: 'tool-call-2' } };
  sendConversationRow(capture.socket, liveStart);
  await capture.fixture.whenStable();
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), 'read_order call 2 started.');
  capture.fixture.destroy();
}
it('does not announce tool rows replayed before the socket is ready',
  keepsHistoryQuiet);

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

async function announcesRecovery(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  const field = capture.root.querySelector<HTMLTextAreaElement>('textarea');
  field?.focus();
  const originalOpen = capture.socket.onopen;
  originalOpen?.(new Event('open'));
  capture.socket.onclose?.(new CloseEvent('close'));
  function resubscribed()
  {
    assert.notStrictEqual(capture.socket.onopen, originalOpen);
  }
  await vi.waitFor(resubscribed);
  capture.socket.onopen?.(new Event('open'));

  const readyMessage = {
    version: 1,
    topic: 'conversation',
    conversationId: 'chat',
    type: wire.ready,
    position: 0,
    generation: 1,
    computerState: wire.ready,
  };
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify(readyMessage),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  const reconnected = capture.root.querySelector('.reconnected-line');
  assert.include(reconnected?.textContent, 'Reconnected at');
  assert.lengthOf(capture.root.querySelectorAll('.reconnected-line'), 1);
  assert.match(capture.fixture.componentInstance['chat'].announcement(), /Reconnected at/);
  assert.strictEqual(document.activeElement, field);

  const progress = capture.fixture.componentInstance['chat'].progress;
  progress.announce('');
  progress.clearReconnect();
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify({ ...readyMessage, computerState: wire.starting }),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();
  assert.isNull(capture.root.querySelector('.reconnected-line'));
  assert.strictEqual(capture.fixture.componentInstance['chat'].reconnectedAt(), '');
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), '');

  capture.socket.onclose?.(new CloseEvent('close'));
  const previousOpen = capture.socket.onopen;
  function resubscribedAgain()
  {
    assert.notStrictEqual(capture.socket.onopen, previousOpen);
  }
  await vi.waitFor(resubscribedAgain);
  capture.socket.onopen?.(new Event('open'));
  capture.socket.onmessage?.(new MessageEvent('message', {
    data: JSON.stringify(readyMessage),
  }));
  await capture.fixture.whenStable();
  assert.match(capture.fixture.componentInstance['chat'].announcement(), /Reconnected again at/);
}
it('announces one recovery after the socket reconnects and its conversation is ready',
  announcesRecovery);

async function ignoresPreviousConnection(): Promise<void>
{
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
      type: wire.ready,
      position: 0,
      generation: 1,
      computerState: wire.ready,
    }),
  }));
  await capture.fixture.whenStable();
  capture.fixture.detectChanges();

  assert.isNull(capture.root.querySelector('.reconnected-line'));
  assert.strictEqual(capture.fixture.componentInstance['chat'].reconnectedAt(), '');
  assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), '');
}
it('does not announce a reconnect that started in the conversation being left',
  ignoresPreviousConnection);

/** A delayed detail check must not restore the request or query after losing access. */
async function revokeDuringDetailRefresh(): Promise<void>
{
  const rows = nativeRefusalRows('native-private');
  const { fixture, root, socket } = await createCaptureWorkspace(rows);
  const workspace = fixture.componentInstance;
  const pending = heldRefresh();
  const refresh = vi.spyOn(workspace['chat'], 'refresh');
  refresh.mockReturnValueOnce(pending.promise);
  const input = root.querySelector<HTMLInputElement>('#session-search');
  const line = root.querySelector<HTMLButtonElement>('.tool-line');
  if (!input || !line)
    throw new Error('Expected session search and a native refusal');

  input.value = 'private query';
  input.dispatchEvent(new Event('input'));
  line.click();
  fixture.detectChanges();
  assert.lengthOf(refresh.mock.calls, 1);
  assert.include(root.textContent, 'Checking saved details');
  assert.include(root.textContent, 'native-private');
  assert.strictEqual(input.value, 'private query');

  socket.onclose?.(new CloseEvent('close', { code: 1008 }));
  fixture.detectChanges();
  assert.strictEqual(workspace['chat'].denied(), true);
  assert.isUndefined(workspace['toolDetails']());
  assert.strictEqual(input.value, '');
  pending.resolve(false);
  await pending.promise;
  await fixture.whenStable();
  assert.strictEqual(workspace['nativeDetailState'](), wire.ready);
  assert.notInclude(root.textContent, 'native-private');
  assert.notInclude(root.textContent, 'Saved details could not be refreshed');
}

it('clears native details and session search before a late refusal', revokeDuringDetailRefresh);
