import { assert } from 'vitest';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import type { WorkspacePost } from '../../../../../../test/support/conversations/workspace/workspace-capture.types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { TestBed } from '@angular/core/testing';
import { WorkspaceComponent } from '../workspace.component';
import { ChatComposerComponent } from '../../elements/chat-composer.component';
import { closePanelDialog, openPanelDialog } from '../../../../../../test/support/dialog-fixture';
import { SOCKET_FACTORY } from '../../../../../../state/connection/socket-factory';
import type { SocketLike } from '../../../../../../state/connection/websocket.types';
import { typeWorkspaceMessage } from '../../../../../../test/support/conversations/workspace-message';
import {
  installWorkspaceBrowser, createCaptureWorkspace, sendConversationRow, toolRows,
} from '../../../../../../test/support/conversations/workspace/workspace-capture';

const wire = {
  uncertain: 'outcome_unknown',
  reviewText: 'Change the note',
  closed: 'conversation.closed',
  requested: 'requested',
  message: 'message.posted',
  started: 'agent.turn_started',
  restricted: 'restricted',
  outputLost: 'agent.output_lost',
  completed: 'agent.turn_completed',
  delta: 'agent.message_delta',
  memoryFree: 'memory_free',
  chat: '/api/chat',
  member: '/auth/me',
  list: '/api/conversations',
  resync: 'resync',
  stop: 'Stop',
  lost: 'lost',
  done: 'done',
  ready: 'ready',
  recovering: 'recovering',
  uploaded: 'file.uploaded',
  delivered: 'file.delivered',
} as const;

installWorkspaceBrowser();

async function dropsClosedApproval(): Promise<void>
{
  const dialogMethods = { showModal: openPanelDialog, close: closePanelDialog };
  Object.assign(HTMLDialogElement.prototype, dialogMethods);
  const usedAt = '2026-10-04T10:17:00Z';
  const approval: ApprovalCard = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-04T10:32:00Z', state: wire.uncertain, stepUp: false,
    canDecide: false, usedAt, uses: [{ permitId: 'permit-1', usedAt }],
    review: { action: wire.reviewText, tool: 'write', target: 'SO-1042', data: '{}',
      destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
  };
  const capture = await createCaptureWorkspace([], [approval]);
  try {
    function showsTerminalApproval(): void
    {
      assert.isNotNull(capture.root.querySelector('.approval-terminal'));
    }
    await vi.waitFor(showsTerminalApproval);
    const line = capture.root.querySelector<HTMLButtonElement>('.approval-terminal')!;
    line.click();
    capture.fixture.detectChanges();
    const drawer = capture.root.querySelector('oc-approval-cards dialog[open]');
    assert.isNotNull(drawer);
    assert.include(drawer?.textContent, '4 Oct 2026, 10:17 UTC');
    let releaseRead: ((response: Response) => void) | undefined;
    function holdApprovalRead(): Promise<Response>
    {
      function saveRelease(resolve: (response: Response) => void): void
      {
        releaseRead = resolve;
      }
      return new Promise<Response>(saveRelease);
    }
    const fetchStub = vi.mocked(fetch);
    fetchStub.mockImplementationOnce(holdApprovalRead);
    const action = drawer?.querySelector<HTMLButtonElement>('.state-action');
    if (!action)
      throw new Error('Missing approval action');
    action.click();
    assert.isDefined(releaseRead);
    const closedRow = { id: 'closed', position: 1, type: wire.closed,
      time: '2026-10-04T10:20:00Z', data: { conversationId: 'chat', closedBy: 'me' } };
    sendConversationRow(capture.socket, closedRow);
    capture.fixture.detectChanges();
    assert.include(capture.root.textContent, 'This session is closed');
    assert.isNull(capture.root.querySelector('oc-approval-cards'));
    assert.isNull(capture.root.querySelector('.approval-terminal'));
    assert.isNull(capture.root.querySelector('oc-approval-cards dialog'));
    assert.notInclude(capture.root.textContent, '4 Oct 2026, 10:17 UTC');
    if (!releaseRead) {
      throw new Error('The approval status read did not start');
    }
    const reply = { cards: [approval], csrf: 'fixture' };
    releaseRead(new Response(JSON.stringify(reply)));
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    assert.isNull(capture.root.querySelector('oc-approval-cards'));
    assert.isNull(capture.root.querySelector('.approval-terminal'));
    assert.isNull(capture.root.querySelector('oc-approval-cards dialog'));
    assert.notInclude(capture.root.textContent, '4 Oct 2026, 10:17 UTC');
  } finally {
    capture.fixture.destroy();
  }
}
it('removes a used approval and its open drawer on closure despite a late approval reply',
  dropsClosedApproval);

async function showsPendingApprovals(): Promise<void>
{
  const approval: ApprovalCard = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-04T10:32:00Z', state: wire.requested, stepUp: false, canDecide: true,
    review: { action: wire.reviewText, tool: 'write', target: 'SO-1042', data: '{}',
      destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
  };
  function currentApprovals(path: string): ApprovalCard[]
  {
    return path.includes('/conversations/chat/approvals') ? [approval] : [];
  }
  const capture = await createCaptureWorkspace([], currentApprovals);
  try {
    function showsWaiting(): void
    {
      assert.include(capture.root.textContent, 'Waiting on you');
    }
    await vi.waitFor(showsWaiting);
    const headerStatus = capture.root.querySelector('.waiting-status');
    assert.strictEqual(headerStatus?.getAttribute('aria-live'), 'polite');
    assert.lengthOf(capture.root.querySelectorAll('.workspace-header [aria-live]'), 1);
    await capture.fixture.componentInstance['chat'].select('county-rollout');
    function hidesWaiting(): void
    {
      assert.notInclude(capture.root.textContent, 'Waiting on you');
    }
    await vi.waitFor(hidesWaiting);
    assert.isNull(capture.root.querySelector('.waiting-status'));
  } finally {
    capture.fixture.destroy();
  }
}
it('shows Waiting on you without adding another live announcement',
  showsPendingApprovals);

function sendsOnEnter(): void
{
  const fixture = TestBed.createComponent(ChatComposerComponent);
  fixture.componentRef.setInput('draft', 'Check the order note');
  fixture.detectChanges();
  const submitted: string[] = [];
  function rememberSubmitted(text: string): void
  {
    submitted.push(text);
  }
  fixture.componentInstance.submitted.subscribe(rememberSubmitted);
  const root = fixtureElement(fixture);
  const field = root.querySelector<HTMLTextAreaElement>('#message');
  if (!field)
    throw new Error('Message field is missing');
  field.focus();
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  field.dispatchEvent(enter);
  assert.strictEqual(enter.defaultPrevented, true);
  assert.deepEqual(submitted, ['Check the order note']);
  fixture.destroy();
}
it('uses Enter in the message field to submit its text',
  sendsOnEnter);

async function clearsApprovalAfterDestroy(): Promise<void>
{
  const approval: ApprovalCard = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-04T10:32:00Z', state: wire.requested, stepUp: false, canDecide: true,
    review: { action: wire.reviewText, tool: 'write', target: 'SO-1042', data: '{}',
      destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
  };
  function currentApprovals(path: string): ApprovalCard[]
  {
    return path.includes('/conversations/chat/approvals') ? [approval] : [];
  }
  const capture = await createCaptureWorkspace([], currentApprovals);
  try {
    function showsWaiting(): void
    {
      assert.include(capture.root.textContent, 'Waiting on you');
    }
    await vi.waitFor(showsWaiting);
    capture.fixture.componentInstance['chat'].newSession();
    capture.fixture.detectChanges();
    await capture.fixture.componentInstance['chat'].select('county-rollout');
    function hidesWaiting(): void
    {
      assert.notInclude(capture.root.textContent, 'Waiting on you');
    }
    await vi.waitFor(hidesWaiting);
    assert.isNull(capture.root.querySelector('.waiting-status'));
  } finally {
    capture.fixture.destroy();
  }
}
it('clears Waiting on you when the approval cards are destroyed',
  clearsApprovalAfterDestroy);

async function preservesIncompleteReply(): Promise<void>
{
  const rows = [
    { id: 'message', position: 1, type: wire.message, time: '2026-10-06T10:00:00Z',
      data: { authorId: 'me', text: 'Draft the reply.' } },
    { id: 'started', position: 2, type: wire.started, time: '2026-10-06T10:00:01Z',
      data: { turnId: 'message', executionMode: wire.restricted } },
    { id: wire.lost, position: 3, type: wire.outputLost, time: '2026-10-06T10:01:00Z',
      data: { turnId: 'message' } },
    { id: 'completed', position: 4, type: wire.completed, time: '2026-10-06T10:01:01Z',
      data: { turnId: 'message' } },
  ];
  const capture = await createCaptureWorkspace(rows, [], 'team');
  try {
    assert.include(capture.root.textContent, "Didn't complete · nothing was repeated");
    assert.notInclude(capture.root.textContent, 'Done');
    assert.isNotNull(capture.root.querySelector('.turn-status'));
    assert.notInclude(capture.root.querySelector('.turn-status')?.textContent, wire.stop);
  } finally {
    capture.fixture.destroy();
  }
}
it('shows lost private output as incomplete and never offers Stop or Done',
  preservesIncompleteReply);

async function pausesSharedChatForRecovery(): Promise<void>
{
  const rows = [
    { id: 'confirmed-message', position: 1, type: wire.message,
      time: '2026-10-06T09:59:00Z', data: { authorId: 'me', text: 'Earlier request.' } },
    { id: 'confirmed-turn', position: 2, type: wire.completed,
      time: '2026-10-06T10:01:00Z', data: { turnId: 'confirmed-message' } },
    { id: 'active-message', position: 3, type: wire.message,
      time: '2026-10-06T10:02:00Z', data: { authorId: 'me', text: 'Current request.' } },
    { id: 'active-start', position: 4, type: wire.started,
      time: '2026-10-06T10:02:01Z', data: { turnId: 'active-message', executionMode: wire.restricted } },
    { id: 'active-delta', position: 5, type: wire.delta,
      time: '2026-10-06T10:02:02Z', data: { turnId: 'active-message', messageId: 'reply', text: 'Working' } },
  ];
  const capture = await createCaptureWorkspace(rows, [], 'team', wire.recovering);
  try {
    assert.include(capture.root.textContent, 'Recovering your authorised context');
    assert.include(capture.root.textContent, 'last confirmed turn was at');
    assert.strictEqual(capture.root.querySelector<HTMLTextAreaElement>('#message')?.disabled, true);
    assert.isNull(capture.root.querySelector('[aria-label="Attach"]'));
    assert.isNull(capture.root.querySelector('.stop'));
  } finally {
    capture.fixture.destroy();
  }
}
it('disables the team composer during recovery and shows the last confirmed turn',
  pausesSharedChatForRecovery);

async function remembersModeWithoutSending(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const field = typeWorkspaceMessage(capture, 'Review the order note');

    function offersMemoryFree(button: HTMLButtonElement): boolean
    {
      return Boolean(button.textContent?.includes('Start a fresh memory-free turn'));
    }
    const buttons = capture.root.querySelectorAll<HTMLButtonElement>('oc-memory-free-notice button');
    const memoryFreeButton = [...buttons].find(offersMemoryFree);
    if (!memoryFreeButton)
      throw new Error('Memory-free choice is missing');
    memoryFreeButton.click();
    capture.fixture.detectChanges();

    assert.strictEqual(field.value, 'Review the order note');
    assert.include(capture.root.textContent, 'This turn has no earlier context');
    assert.include(capture.root.textContent, 'This mode applies to your next turn');
    function postsData(call: string): boolean
    {
      return call.startsWith('POST ');
    }
    assert.deepEqual(capture.calls.filter(postsData), []);
    assert.isNull(capture.root.querySelector('[aria-label="Attach"]'));

    const send = capture.root.querySelector<HTMLButtonElement>('.send');
    send?.click();
    await capture.fixture.whenStable();
    assert.deepInclude(capture.postBodies.at(-1), {
      text: 'Review the order note', executionMode: wire.memoryFree,
    });
  } finally {
    capture.fixture.destroy();
  }
}
it('keeps a memory-free choice in the draft and does not send it',
  remembersModeWithoutSending);

async function showsCheckedPayer(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    function showsPayer(): void
    {
      assert.include(capture.root.textContent, 'Sales team');
    }
    await vi.waitFor(showsPayer);
    assert.notInclude(capture.root.textContent, 'opaque-sales');
    assert.include(capture.calls, 'GET /api/chat/groups/opaque-sales');
    const avatar = capture.root.querySelector('.avatar.agent');
    assert.strictEqual(avatar?.getAttribute('aria-label'), 'Shared assistant');
  } finally {
    capture.fixture.destroy();
  }
}
it('shows the checked paying group name in a private team session',
  showsCheckedPayer);

async function waitsForSessionList(): Promise<void>
{
  history.replaceState({}, '', '/workspace');
  function initialReply(path: string)
  {
    if (path === wire.chat)
      return { memberId: 'me', assistantId: 'assistant' };
    if (path === wire.member)
      return { authenticated: true, user: { name: 'Alex' } };
    if (path === wire.list)
      return { rows: [], nextCursor: 'next' };
    return {};
  }
  function unfinished(input: RequestInfo | URL): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    return Promise.resolve(new Response(JSON.stringify(initialReply(path))));
  }
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(unfinished);
  const socket: SocketLike = { readyState: 1, onopen: null, onclose: null, onerror: null,
    onmessage: null, send: vi.fn(), close: vi.fn() };
  function socketFactory(): SocketLike
  {
    return socket;
  }
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY, useValue: socketFactory }] });
  const fixture = TestBed.createComponent(WorkspaceComponent);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  assert.notInclude(root.textContent, 'No conversations yet');
  fixture.destroy();
}
it('does not call an unfinished workspace list empty',
  waitsForSessionList);

const linkedSessionPositions = ['recent-page-two', 'archived'] as const;

async function resumesLinkedTeam(placement: typeof linkedSessionPositions[number]): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team', wire.ready, placement);
  try {
    const chat = capture.fixture.componentInstance['chat'];
    assert.strictEqual(chat.selected(), 'chat');
    assert.strictEqual(chat.teamSession(), true);
    assert.strictEqual(chat.executionMode(), wire.restricted);
    assert.strictEqual(chat.selectedAssistantId(), 'assistant');
    function requestsListPage(call: string): boolean
    {
      return call.includes('limit=50');
    }
    assert.strictEqual(capture.calls.some(requestsListPage), true);
  } finally {
    capture.fixture.destroy();
  }
}
it.each(linkedSessionPositions)(
  'resumes a %s team session with its own assistant in restricted mode', resumesLinkedTeam);

async function hidesInaccessibleChat(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], undefined, wire.ready, 'missing');
  try {
    assert.include(capture.root.textContent, "This conversation isn't available");
    assert.notInclude(capture.root.textContent, 'Access unavailable');
    assert.isNull(capture.root.querySelector('.composer-dock'));
    function requestsArchive(call: string): boolean
    {
      return call.includes('section=archived');
    }
    assert.strictEqual(capture.calls.some(requestsArchive), true);
  } finally {
    capture.fixture.destroy();
  }
}
it('shows the generic unavailable state for an inaccessible saved session',
  hidesInaccessibleChat);

async function concealsRevokedPages(status: 401 | 403): Promise<void>
{
  const capture = await createCaptureWorkspace(
    [], [], undefined, wire.ready, 'denied-page-two', true, false, 'missing', status);
  try {
    const chat = capture.fixture.componentInstance['chat'];
    assert.strictEqual(chat.denied(), true);
    assert.deepEqual(chat.conversations(), []);
    assert.notInclude(capture.root.textContent, 'Private client notes');
    assert.include(capture.root.textContent, 'You no longer have access');
  } finally {
    capture.fixture.destroy();
  }
}
it.each([401, 403] as const)(
  'clears earlier session names when a later saved-link page returns %i', concealsRevokedPages);

async function keepsSavedRowsOnResync(): Promise<void>
{
  const savedRow = { id: 'saved', position: 1, type: wire.message,
    time: '2026-10-04T10:00:00Z', data: { text: 'Keep this message', authorId: 'me' } };
  const capture = await createCaptureWorkspace([savedRow]);
  try {
    capture.setMessageStatus(503);
    const resync = { version: 1, topic: 'conversation', type: wire.resync,
      conversationId: 'chat', position: 1, generation: 1 };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(resync) }));
    function historyFailed(): void
    {
      assert.strictEqual(capture.fixture.componentInstance['chat'].historyFailure(), true);
    }
    await vi.waitFor(historyFailed);
    capture.fixture.detectChanges();
    assert.include(capture.root.textContent, 'Keep this message');
    assert.include(capture.root.textContent, 'Showing what we loaded at');
    assert.notInclude(capture.root.textContent, 'No messages were loaded');
    capture.rows.splice(0, 1, { ...savedRow, id: 'replacement',
      data: { text: 'Replacement message', authorId: 'me' } });
    capture.setMessageStatus(200);
    await capture.fixture.componentInstance['chat'].retryRead();
    capture.fixture.detectChanges();
    assert.include(capture.root.textContent, 'Replacement message');
    assert.notInclude(capture.root.textContent, 'Keep this message');
    assert.lengthOf(capture.fixture.componentInstance['chat'].rows(), 1);
  } finally {
    capture.fixture.destroy();
  }
}
it('keeps saved rows when a socket resync read temporarily fails',
  keepsSavedRowsOnResync);

async function hidesUnavailableHeading(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.sessions.lookupFailed();
    capture.fixture.detectChanges();
    const heading = capture.root.querySelector('h1');
    assert.include(heading?.textContent, 'Unavailable');
    assert.strictEqual(heading?.getAttribute('title'), 'Unavailable');
  } finally {
    capture.fixture.destroy();
  }
}
it('hides the saved title from the unavailable heading tooltip',
  hidesUnavailableHeading);

async function retriesChangedList(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], undefined, wire.ready, 'changed-twice');
  try {
    assert.include(capture.root.textContent, 'Conversation list changed again');
    assert.notInclude(capture.root.textContent, 'Could not load the conversation');
    assert.include(capture.root.querySelector('.error button')?.textContent, 'Retry');
    function requestsRecent(call: string): boolean
    {
      return call.includes('section=recent');
    }
    assert.lengthOf(capture.calls.filter(requestsRecent), 2);
  } finally {
    capture.fixture.destroy();
  }
}
it('offers Retry when a saved session list changes twice',
  retriesChangedList);

function isDisabledModeButton(button: HTMLButtonElement): boolean
{
  return button.disabled;
}

function isStopButton(button: HTMLButtonElement): boolean
{
  return button.textContent?.trim() === wire.stop;
}

function memoryModeButtons(root: HTMLElement): HTMLButtonElement[]
{
  return [...root.querySelectorAll<HTMLButtonElement>('.mode-choice button')];
}

async function explainsSelectedMode(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const footnote = capture.root.querySelector('.composer-footnote');
    assert.include(footnote?.textContent, "this turn is not saved on the shared computer's disk");
    const memoryFree = memoryModeButtons(capture.root)[1]!;
    memoryFree.click();
    capture.fixture.detectChanges();
    assert.include(footnote?.textContent, "This turn has no earlier context and writes to the shared computer's disk");
    assert.include(capture.root.querySelector('.composer-dock')?.textContent, 'This turn has no earlier context');
    const restricted = memoryModeButtons(capture.root)[0]!;
    restricted.click();
    capture.fixture.detectChanges();
    assert.include(footnote?.textContent, "this turn is not saved on the shared computer's disk");
  } finally {
    capture.fixture.destroy();
  }
}
it('flips the composer footnote to match the selected memory mode',
  explainsSelectedMode);

async function retriesSameMemoryFreeMessage(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.chooseMemoryFree();
    capture.setMessageStatus(503);
    assert.strictEqual(await chat.send('Keep this mode'), false);
    capture.fixture.detectChanges();
    const buttons = memoryModeButtons(capture.root);
    assert.strictEqual(buttons.every(isDisabledModeButton), true);
    assert.include(capture.root.textContent, 'Retry or discard the queued message first');
    buttons[0]!.click();
    chat.choosePrivate();
    assert.strictEqual(chat.executionMode(), wire.memoryFree);
    capture.setMessageStatus(200);
    assert.strictEqual(await chat.send('Keep this mode'), true);
    assert.deepEqual(capture.postBodies.at(-1), capture.postBodies.at(-2));
    assert.deepInclude(capture.postBodies.at(-1), { executionMode: wire.memoryFree });
  } finally {
    capture.fixture.destroy();
  }
}
it('locks the mode of a queued memory-free message and retries that same command',
  retriesSameMemoryFreeMessage);

function recoveredTurnRows(state: typeof wire.lost | typeof wire.done): ChatRow[]
{
  const rows: ChatRow[] = [
    { id: 'request', position: 1, type: wire.message, time: '2026-10-06T10:02:00Z',
      data: { authorId: 'me', text: 'My request' } },
  ];
  const type = state === wire.lost ? wire.outputLost : wire.completed;
  rows.push({ id: 'outcome', position: 2, type, time: '2026-10-06T10:03:01Z',
    data: { turnId: 'request' } });
  return rows;
}

async function limitsLostRequestNotice(): Promise<void>
{
  const capture = await createCaptureWorkspace(recoveredTurnRows(wire.done), [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.progress.recordRecovery(true, '2026-10-06T10:03:00Z');
    capture.fixture.detectChanges();
    assert.notInclude(capture.root.textContent, "Your last request didn't complete");
    chat.transcript.replace(recoveredTurnRows(wire.lost));
    capture.fixture.detectChanges();
    assert.include(capture.root.textContent, "Your last request didn't complete");
    chat.progress.recordRecovery(true, '2026-10-06T10:04:00Z');
    capture.fixture.detectChanges();
    assert.notInclude(capture.root.textContent, "Your last request didn't complete");
    chat.progress.recordRecovery(true, '2026-10-06T10:03:00Z');
    const later = recoveredTurnRows(wire.done);
    later[0]!['id'] = 'later';
    later[0]!['position'] = 3;
    later[1]!['position'] = 4;
    later[1]!['data'] = { turnId: 'later' };
    const updatedRows = [...chat.rows(), ...later];
    chat.transcript.replace(updatedRows);
    capture.fixture.detectChanges();
    assert.notInclude(capture.root.textContent, "Your last request didn't complete");
    chat.transcript.replace([]);
    capture.fixture.detectChanges();
    assert.notInclude(capture.root.textContent, "Your last request didn't complete");
  } finally {
    capture.fixture.destroy();
  }
}
it('shows the fresh-computer lost-request notice only for the affected last turn',
  limitsLostRequestNotice);

async function announcesMemoryFreeChoice(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const button = capture.root.querySelector<HTMLButtonElement>('oc-memory-free-notice button')!;
    button.focus();
    button.click();
    capture.fixture.detectChanges();
    assert.strictEqual(document.activeElement, capture.root.querySelector('#message'));
    assert.strictEqual(capture.fixture.componentInstance['chat'].announcement(), 'Memory-free selected. This turn has no earlier context and writes to the shared disk.');
  } finally {
    capture.fixture.destroy();
  }
}
it('announces memory-free selection and focuses the composer from the notice',
  announcesMemoryFreeChoice);

async function restoresComposerAfterRecovery(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    const field = capture.root.querySelector<HTMLTextAreaElement>('#message')!;
    field.focus();
    const recovering = { version: 1, type: wire.ready, topic: 'conversation',
      conversationId: 'chat', generation: 1, position: 0, computerState: wire.recovering };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(recovering) }));
    capture.fixture.detectChanges();
    assert.strictEqual(chat.announcement(), 'Your computer is recovering. Sending is paused.');
    assert.include(capture.root.textContent, 'Recovering your authorised context');
    document.body.tabIndex = -1;
    document.body.focus();
    assert.strictEqual(document.activeElement, document.body);
    const ready = { ...recovering, computerState: wire.ready };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
    capture.fixture.detectChanges();
    assert.strictEqual(chat.announcement(), 'Your computer is ready again. You can send.');
    assert.strictEqual(document.activeElement, field);
  } finally {
    capture.fixture.destroy();
  }
}
it('announces recovery, explains it in personal chats and restores lost composer focus',
  restoresComposerAfterRecovery);

async function hidesStopDuringRecovery(): Promise<void>
{
  const capture = await createCaptureWorkspace([
    { id: 'request', position: 1, type: wire.message, time: '2026-10-06T10:02:00Z',
      data: { authorId: 'me', text: 'Work on this' } },
    { id: 'delta', position: 2, type: wire.delta, time: '2026-10-06T10:02:01Z',
      data: { turnId: 'request', messageId: 'reply', text: 'Partial reply' } },
  ], [], 'team', wire.recovering);
  try {
    const notice = capture.root.querySelector('oc-recovery-notice')!;
    const replies = capture.root.querySelectorAll('article');
    const lastReply = replies.item(1);
    assert.isOk(lastReply.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING);
    const stopButtons = [...capture.root.querySelectorAll('button')]
      .filter(isStopButton);
    assert.lengthOf(stopButtons, 0);
  } finally {
    capture.fixture.destroy();
  }
}
it('places recovery after the last reply and hides both Stop buttons',
  hidesStopDuringRecovery);

async function pausesRetryDuringRecovery(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    capture.setMessageStatus(503);
    await chat.send('Wait for recovery');
    const before = capture.postBodies.length;
    chat.progress.updateComputer(wire.recovering);
    capture.setMessageStatus(200);
    capture.fixture.detectChanges();
    const retry = capture.root.querySelector<HTMLButtonElement>('.connection-strip button')!;
    assert.strictEqual(retry.disabled, true);
    assert.include(retry.title, 'Sending is paused');
    assert.strictEqual(await chat.send('Wait for recovery'), false);
    assert.lengthOf(capture.postBodies, before);
  } finally {
    capture.fixture.destroy();
  }
}
it('pauses queued Retry during recovery and keeps the pending message mode',
  pausesRetryDuringRecovery);

async function restoresPrivateDefault(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    assert.strictEqual(await chat.send('Default private'), true);
    assert.notProperty(capture.postBodies.at(-1), 'executionMode');
    chat.transcript.replace([]);
    chat.chooseMemoryFree();
    assert.strictEqual(await chat.send('One memory-free turn'), true);
    assert.deepInclude(capture.postBodies.at(-1), { executionMode: wire.memoryFree });
    assert.strictEqual(chat.executionMode(), wire.restricted);
    chat.transcript.replace([]);
    assert.strictEqual(await chat.send('Private again'), true);
    assert.notProperty(capture.postBodies.at(-1), 'executionMode');
    assert.notDeepInclude(capture.postBodies.at(-1), { id: requirePostedCommand(capture.postBodies.at(-2)).id });
  } finally {
    capture.fixture.destroy();
  }
}
it('sends team turns privately by default and resets memory-free after a 200 receipt',
  restoresPrivateDefault);

async function ignoresMemoryModeForPersonal(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.chooseMemoryFree();
    assert.strictEqual(await chat.send('Personal request'), true);
    assert.notProperty(capture.postBodies.at(-1), 'executionMode');
  } finally {
    capture.fixture.destroy();
  }
}
it('omits executionMode in personal chats even when the mode signal is memory-free',
  ignoresMemoryModeForPersonal);

async function preservesInterruptedOutput(): Promise<void>
{
  // Start at 10:00 in the browser's local time zone and send UTC timestamps over the wire.
  const capture = await createCaptureWorkspace([
    { id: wire.done, position: 1, type: wire.message, time: new Date('2026-10-06T10:00:00').toISOString(),
      data: { authorId: 'me', text: 'Earlier' } },
    { id: 'done-end', position: 2, type: wire.completed, time: new Date('2026-10-06T10:01:00').toISOString(),
      data: { turnId: wire.done } },
    { id: wire.lost, position: 3, type: wire.message, time: new Date('2026-10-06T10:02:00').toISOString(),
      data: { authorId: 'me', text: 'Later' } },
    { id: 'partial', position: 4, type: wire.delta, time: new Date('2026-10-06T10:02:01').toISOString(),
      data: { turnId: wire.lost, messageId: 'reply', text: 'Partial answer' } },
    { id: 'lost-output', position: 5, type: wire.outputLost, time: new Date('2026-10-06T10:03:01').toISOString(),
      data: { turnId: wire.lost } },
    { id: 'lost-end', position: 6, type: wire.completed, time: new Date('2026-10-06T10:04:00').toISOString(),
      data: { turnId: wire.lost } },
  ], [], 'team', wire.recovering);
  try {
    assert.include(capture.root.textContent, 'Reply did not complete · partial reply kept');
    assert.include(capture.root.textContent, 'Your last confirmed turn was at 10:01');
    const chat = capture.fixture.componentInstance['chat'];
    const rows = chat.rows();
    const withoutCompletion = rows.slice(0, -1);
    chat.transcript.replace(withoutCompletion);
    chat.progress.updateComputer(wire.ready);
    capture.fixture.detectChanges();
    const stopButtons = [...capture.root.querySelectorAll('button')]
      .filter(isStopButton);
    assert.lengthOf(stopButtons, 0);
  } finally {
    capture.fixture.destroy();
  }
}
it('keeps partial lost output and counts only a genuinely completed turn as confirmed',
  preservesInterruptedOutput);

async function clearsComputerOnSwitch(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.progress.recordRecovery(true, '2026-10-06T10:03:00Z');
    const selection = chat.select('another');
    assert.strictEqual(chat.computerRecovered(), false);
    assert.strictEqual(chat.computerLostAt(), '');
    await selection;
  } finally {
    capture.fixture.destroy();
  }
}
it('clears recovered state when switching chats before the new feed arrives',
  clearsComputerOnSwitch);

async function keepsOneUnconfirmedCommand(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const field = typeWorkspaceMessage(capture, 'Keep my words');
    capture.setMessageStatus(0);
    vi.useFakeTimers();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.advanceTimersByTimeAsync(1_100);
    vi.useRealTimers();
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    assert.lengthOf(capture.postBodies, 1);
    assert.strictEqual(field.value, 'Keep my words');
    const command = requirePostedCommand(capture.postBodies[0]);
    const statusRead = `GET /api/conversations/chat/changes/${command.id}`;
    function checksReceipt(call: string): boolean
    {
      return call === statusRead;
    }
    assert.lengthOf(capture.calls.filter(checksReceipt), 5);
    assert.include(capture.root.textContent, command.id);
    const chat = capture.fixture.componentInstance['chat'];
    await chat.select('another');
    chat.newSession();
    assert.strictEqual(chat.selected(), 'chat');
    assert.lengthOf(capture.postBodies, 1);
    assert.include(capture.root.textContent, "We couldn't tell whether your message was recorded");
  } finally {
    capture.fixture.destroy();
  }
}
it('keeps typed text and a single pending command after a lost send reply',
  keepsOneUnconfirmedCommand);

async function retainsRefusedDraft(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const field = typeWorkspaceMessage(capture, 'My draft');
    capture.setMessageStatus(400);
    const send = capture.root.querySelector<HTMLButtonElement>('.send');
    if (!send)
      throw new Error('Missing message button');
    send.click();
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    assert.notInclude(capture.root.textContent, "couldn't tell whether");
    assert.strictEqual(field.value, 'My draft');
    capture.setMessageStatus(200);
    const chat = capture.fixture.componentInstance['chat'];
    assert.strictEqual(await chat.refresh(), true);
    assert.strictEqual(chat.error(), '');
    assert.strictEqual(field.value, 'My draft');
  } finally {
    capture.fixture.destroy();
  }
}
it('keeps typed text on a refused send and does not report a healthy refresh as failed',
  retainsRefusedDraft);

async function checksMissingReceipt(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    capture.setMessageStatus(0);
    assert.strictEqual(await chat.send('Already received'), false);
    const command = requirePostedCommand(capture.postBodies[0]);
    capture.confirmPendingMessage();
    assert.strictEqual(await chat.send('Already received'), true);
    assert.lengthOf(capture.postBodies, 1);
    assert.include(capture.calls, `GET /api/conversations/chat/changes/${command.id}`);
    assert.strictEqual(chat.queued(), false);
    chat.transcript.replace([]);
    capture.setMessageStatus(200);
    assert.strictEqual(await chat.send('Next message'), true);
    assert.notDeepInclude(capture.postBodies.at(-1), { id: command.id });
  } finally {
    capture.fixture.destroy();
  }
}
it('checks a lost send reply with a 200 receipt and clears its pending command',
  checksMissingReceipt);

function isConversationCreation(body: WorkspacePost)
{
  return 'conversationId' in body;
}

function requirePostedCommand(body: WorkspacePost | undefined): WorkspacePost
{
  if (!body)
    throw new Error('No command was sent');
  return body;
}

async function separatesNewChats(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.newSession();
    assert.strictEqual(await chat.send('First new conversation'), true);
    chat.newSession();
    assert.strictEqual(await chat.send('Second new conversation'), true);
    const creates = capture.postBodies.filter(isConversationCreation);
    assert.lengthOf(creates, 2);
    assert.notStrictEqual(creates[1]!.conversationId, creates[0]!.conversationId);
    assert.notStrictEqual(creates[1]!.id, creates[0]!.id);
  } finally {
    capture.fixture.destroy();
  }
}
it('creates two fresh conversations in one visit with separate commands',
  separatesNewChats);

async function waitsForCreationReceipt(): Promise<void>
{
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.newSession();
    capture.setMessageStatus(0);
    const requests = vi.mocked(fetch);
    const originalFetch = requests.getMockImplementation()!;
    const statusReads: { path: string; status: number }[] = [];
    async function brieflyMissing(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
    {
      const path = input instanceof Request ? input.url : String(input);
      const reply = await originalFetch(input, init);
      if (path.includes('/changes/')) {
        statusReads.push({ path, status: reply.status });
        capture.fixture.detectChanges();
        assert.notInclude(capture.root.textContent, "couldn't tell whether");
        capture.confirmPendingMessage();
      }
      return reply;
    }
    requests.mockImplementation(brieflyMissing);
    const field = typeWorkspaceMessage(capture, 'First message');
    await capture.fixture.componentInstance['send'](field.value);
    capture.fixture.detectChanges();
    assert.notInclude(capture.root.textContent, "couldn't tell whether");
    assert.strictEqual(field.value, '');
    assert.lengthOf(capture.postBodies, 2);
    const command = requirePostedCommand(capture.postBodies[1]);
    const statusPath = `/api/conversations/${chat.selected()}/changes/${command.id}`;
    assert.deepEqual(statusReads, [{ path: statusPath, status: 404 }, { path: statusPath, status: 200 }]);
  } finally {
    capture.fixture.destroy();
  }
}
it('confirms a first send after its reply is lost and its status briefly returns 404',
  waitsForCreationReceipt);

async function holdsPendingMessage(): Promise<void>
{
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    capture.setMessageStatus(202);
    const chat = capture.fixture.componentInstance['chat'];
    assert.strictEqual(await chat.send('Wait for the receipt'), false);
    assert.strictEqual(chat.queued(), true);
    assert.lengthOf(chat.turns(), 0);
  } finally {
    capture.fixture.destroy();
  }
}
it('keeps a message pending until its send returns a 200 receipt',
  holdsPendingMessage);

async function loadsChatWithDeliveredUpload(outcome: string)
{
  const rows = toolRows();
  const upload = { id: 'upload', position: rows.length + 1, type: wire.uploaded,
    time: '2026-10-03T10:00:01Z', data: { conversationId: 'chat', fileId: 'file',
      uploadedBy: 'me', name: 'notes.txt', size: 5, mime: 'text/plain' } };
  rows.push(upload);
  const delivered = { id: 'delivered', position: rows.length + 1, type: wire.delivered,
    time: '2026-10-03T10:00:02Z', data: { fileId: 'file', outcome } };
  rows.push(delivered);
  const capture = await createCaptureWorkspace(rows);
  assert.notInclude(capture.root.textContent, 'Could not load the conversation');
  assert.include(capture.root.querySelector('.transcript .file-card')?.textContent, 'notes.txt');
  assert.isNotNull(capture.root.querySelector('.tool-line'));
}
it.each(['saved', 'kept_existing'])(
  'loads the workspace with legacy rows and an upload with outcome %s', loadsChatWithDeliveredUpload);
