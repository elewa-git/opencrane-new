import { fixtureElement } from '../../../../../../test/support/fixture-element';
import type { WorkspacePost } from '../../../../../../test/support/workspace-capture.types';
import type { ChatRow } from '@opencrane/protocol';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { TestBed } from '@angular/core/testing';
import { WorkspaceComponent } from '../workspace.component';
import { ChatComposerComponent } from '../../elements/chat-composer.component';
import { closePanelDialog, openPanelDialog } from '../../../../../../test/support/dialog-fixture';
import { SOCKET_FACTORY, type SocketLike } from '../../../../../../state/connection/socket-factory';
import { typeWorkspaceMessage } from '../../../../../../test/support/workspace-message';
import {
  installWorkspaceBrowser, createCaptureWorkspace, sendConversationRow, toolRows,
} from '../../../../../../test/support/workspace-capture';

installWorkspaceBrowser();

it('removes a used approval and its open drawer on closure despite a late approval reply',
  async () => {
    const dialogMethods = { showModal: openPanelDialog, close: closePanelDialog };
    Object.assign(HTMLDialogElement.prototype, dialogMethods);
    const usedAt = '2026-10-04T10:17:00Z';
    const approval: ApprovalCard = {
      approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
      expiresAt: '2026-10-04T10:32:00Z', state: 'outcome_unknown', stepUp: false,
      canDecide: false, usedAt, uses: [{ permitId: 'permit-1', usedAt }],
      review: { action: 'Change the note', tool: 'write', target: 'SO-1042', data: '{}',
        destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
    };
    const capture = await createCaptureWorkspace([], [approval]);
    try {
      await vi.waitFor(() => expect(capture.root.querySelector('.approval-terminal'))
        .not.toBeNull());
      const line = capture.root.querySelector<HTMLButtonElement>('.approval-terminal')!;
      line.click();
      capture.fixture.detectChanges();
      const drawer = capture.root.querySelector('oc-approval-cards dialog[open]');
      expect(drawer).not.toBeNull();
      expect(drawer?.textContent).toContain('4 Oct 2026, 10:17 UTC');
      let releaseRead: ((response: Response) => void) | undefined;
      function holdApprovalRead(): Promise<Response> {
        function saveRelease(resolve: (response: Response) => void): void {
          releaseRead = resolve;
        }
        return new Promise<Response>(saveRelease);
      }
      vi.mocked(fetch).mockImplementationOnce(holdApprovalRead);
      drawer?.querySelector<HTMLButtonElement>('.state-action')!.click();
      expect(releaseRead).toBeDefined();
      const closedRow = { id: 'closed', position: 1, type: 'conversation.closed',
        time: '2026-10-04T10:20:00Z', data: { conversationId: 'chat', closedBy: 'me' } };
      sendConversationRow(capture.socket, closedRow);
      capture.fixture.detectChanges();
      expect(capture.root.textContent).toContain('This session is closed');
      expect(capture.root.querySelector('oc-approval-cards')).toBeNull();
      expect(capture.root.querySelector('.approval-terminal')).toBeNull();
      expect(capture.root.querySelector('oc-approval-cards dialog')).toBeNull();
      expect(capture.root.textContent).not.toContain('4 Oct 2026, 10:17 UTC');
      if (!releaseRead) {
        throw new Error('The approval status read did not start');
      }
      const reply = { cards: [approval], csrf: 'fixture' };
      releaseRead(new Response(JSON.stringify(reply)));
      await capture.fixture.whenStable();
      capture.fixture.detectChanges();
      expect(capture.root.querySelector('oc-approval-cards')).toBeNull();
      expect(capture.root.querySelector('.approval-terminal')).toBeNull();
      expect(capture.root.querySelector('oc-approval-cards dialog')).toBeNull();
      expect(capture.root.textContent).not.toContain('4 Oct 2026, 10:17 UTC');
    } finally {
      capture.fixture.destroy();
    }
  });

it('shows Waiting on you without adding another live announcement', async () => {
  const approval: ApprovalCard = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-04T10:32:00Z', state: 'requested', stepUp: false, canDecide: true,
    review: { action: 'Change the note', tool: 'write', target: 'SO-1042', data: '{}',
      destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
  };
  const capture = await createCaptureWorkspace([], path =>
    path.includes('/conversations/chat/approvals') ? [approval] : []);
  try {
    await vi.waitFor(() => expect(capture.root.textContent).toContain('Waiting on you'));
    const headerStatus = capture.root.querySelector('.waiting-status');
    expect(headerStatus?.getAttribute('aria-live')).toBe('polite');
    expect(capture.root.querySelectorAll('.workspace-header [aria-live]')).toHaveLength(1);
    await capture.fixture.componentInstance['chat'].select('county-rollout');
    await vi.waitFor(() => expect(capture.root.textContent).not.toContain('Waiting on you'));
    expect(capture.root.querySelector('.waiting-status')).toBeNull();
  } finally {
    capture.fixture.destroy();
  }
});

it('uses Enter in the message field to submit its text', () => {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  fixture.componentRef.setInput('draft', 'Check the order note');
  fixture.detectChanges();
  const submitted: string[] = [];
  fixture.componentInstance.submitted.subscribe(text => submitted.push(text));
  const root = fixtureElement(fixture);
  const field = root.querySelector<HTMLTextAreaElement>('#message');
  if (!field) throw new Error('Message field is missing');
  field.focus();
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  field.dispatchEvent(enter);
  expect(enter.defaultPrevented).toBe(true);
  expect(submitted).toEqual(['Check the order note']);
  fixture.destroy();
});

it('clears Waiting on you when the approval cards are destroyed', async () => {
  const approval: ApprovalCard = {
    approvalId: 'a'.repeat(64), conversationId: 'chat', requesterId: 'me',
    expiresAt: '2026-10-04T10:32:00Z', state: 'requested', stepUp: false, canDecide: true,
    review: { action: 'Change the note', tool: 'write', target: 'SO-1042', data: '{}',
      destination: 'ERP', account: 'No account', consequence: 'Changes the draft.' },
  };
  const capture = await createCaptureWorkspace([], path =>
    path.includes('/conversations/chat/approvals') ? [approval] : []);
  try {
    await vi.waitFor(() => expect(capture.root.textContent).toContain('Waiting on you'));
    capture.fixture.componentInstance['chat'].newSession();
    capture.fixture.detectChanges();
    await capture.fixture.componentInstance['chat'].select('county-rollout');
    await vi.waitFor(() => expect(capture.root.textContent).not.toContain('Waiting on you'));
    expect(capture.root.querySelector('.waiting-status')).toBeNull();
  } finally {
    capture.fixture.destroy();
  }
});

it('shows lost private output as incomplete and never offers Stop or Done', async () => {
  const rows = [
    { id: 'message', position: 1, type: 'message.posted', time: '2026-10-06T10:00:00Z',
      data: { authorId: 'me', text: 'Draft the reply.' } },
    { id: 'started', position: 2, type: 'agent.turn_started', time: '2026-10-06T10:00:01Z',
      data: { turnId: 'message', executionMode: 'restricted' } },
    { id: 'lost', position: 3, type: 'agent.output_lost', time: '2026-10-06T10:01:00Z',
      data: { turnId: 'message' } },
    { id: 'completed', position: 4, type: 'agent.turn_completed', time: '2026-10-06T10:01:01Z',
      data: { turnId: 'message' } },
  ];
  const capture = await createCaptureWorkspace(rows, [], 'team');
  try {
    expect(capture.root.textContent).toContain("Didn't complete · nothing was repeated");
    expect(capture.root.textContent).not.toContain('Done');
    expect(capture.root.querySelector('.turn-status')).not.toBeNull();
    expect(capture.root.querySelector('.turn-status')?.textContent).not.toContain('Stop');
  } finally {
    capture.fixture.destroy();
  }
});

it('disables the team composer during recovery and shows the last confirmed turn', async () => {
  const rows = [
    { id: 'confirmed-message', position: 1, type: 'message.posted',
      time: '2026-10-06T09:59:00Z', data: { authorId: 'me', text: 'Earlier request.' } },
    { id: 'confirmed-turn', position: 2, type: 'agent.turn_completed',
      time: '2026-10-06T10:01:00Z', data: { turnId: 'confirmed-message' } },
    { id: 'active-message', position: 3, type: 'message.posted',
      time: '2026-10-06T10:02:00Z', data: { authorId: 'me', text: 'Current request.' } },
    { id: 'active-start', position: 4, type: 'agent.turn_started',
      time: '2026-10-06T10:02:01Z', data: { turnId: 'active-message', executionMode: 'restricted' } },
    { id: 'active-delta', position: 5, type: 'agent.message_delta',
      time: '2026-10-06T10:02:02Z', data: { turnId: 'active-message', messageId: 'reply', text: 'Working' } },
  ];
  const capture = await createCaptureWorkspace(rows, [], 'team', 'recovering');
  try {
    expect(capture.root.textContent).toContain('Recovering your authorised context');
    expect(capture.root.textContent).toContain('last confirmed turn was at');
    expect(capture.root.querySelector<HTMLTextAreaElement>('#message')?.disabled).toBe(true);
    expect(capture.root.querySelector('[aria-label="Attach"]')).toBeNull();
    expect(capture.root.querySelector('.stop')).toBeNull();
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps a memory-free choice in the draft and does not send it', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const field = typeWorkspaceMessage(capture, 'Review the order note');

    const memoryFreeButton = [...capture.root.querySelectorAll<HTMLButtonElement>(
      'oc-memory-free-notice button')]
      .find(button => button.textContent?.includes('Start a fresh memory-free turn'));
    if (!memoryFreeButton) throw new Error('Memory-free choice is missing');
    memoryFreeButton.click();
    capture.fixture.detectChanges();

    expect(field.value).toBe('Review the order note');
    expect(capture.root.textContent).toContain('This turn has no earlier context');
    expect(capture.root.textContent).toContain('This mode applies to your next turn');
    expect(capture.calls.filter(call => call.startsWith('POST '))).toEqual([]);
    expect(capture.root.querySelector('[aria-label="Attach"]')).toBeNull();

    capture.root.querySelector<HTMLButtonElement>('.send')?.click();
    await capture.fixture.whenStable();
    expect(capture.postBodies.at(-1)).toMatchObject({
      text: 'Review the order note', executionMode: 'memory_free',
    });
  } finally {
    capture.fixture.destroy();
  }
});

it('shows the checked paying group name in a private team session', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    await vi.waitFor(() => expect(capture.root.textContent).toContain('Sales team'));
    expect(capture.root.textContent).not.toContain('opaque-sales');
    expect(capture.calls).toContain('GET /api/chat/groups/opaque-sales');
    expect(capture.root.querySelector('.avatar.agent')?.getAttribute('aria-label'))
      .toBe('Shared assistant');
  } finally {
    capture.fixture.destroy();
  }
});

it('does not call an unfinished workspace list empty', async () => {
  history.replaceState({}, '', '/workspace');
  function initialReply(path: string)
  {
    if (path === '/api/chat')
      return { memberId: 'me', assistantId: 'assistant' };
    if (path === '/auth/me')
      return { authenticated: true, user: { name: 'Alex' } };
    if (path === '/api/conversations')
      return { rows: [], nextCursor: 'next' };
    return {};
  }
  function unfinished(input: RequestInfo | URL): Promise<Response>
  {
    const path = input instanceof Request ? input.url : String(input);
    return Promise.resolve(new Response(JSON.stringify(initialReply(path))));
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(unfinished);
  const socket: SocketLike = { readyState: 1, onopen: null, onclose: null, onerror: null,
    onmessage: null, send: vi.fn(), close: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: SOCKET_FACTORY,
    useValue: () => socket }] });
  const fixture = TestBed.createComponent(WorkspaceComponent);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  expect(root.textContent).not.toContain('No conversations yet');
  fixture.destroy();
});

it.each(['recent-page-two', 'archived'] as const)(
  'resumes a %s team session with its own assistant in restricted mode', async placement => {
    const capture = await createCaptureWorkspace([], [], 'team', 'ready', placement);
    try {
      const chat = capture.fixture.componentInstance['chat'];
      expect(chat.selected()).toBe('chat');
      expect(chat.teamSession()).toBe(true);
      expect(chat.executionMode()).toBe('restricted');
      expect(chat.selectedAssistantId()).toBe('assistant');
      expect(capture.calls.some(call => call.includes('limit=50'))).toBe(true);
    } finally {
      capture.fixture.destroy();
    }
  },
);

it('shows the generic unavailable state for an inaccessible saved session', async () => {
  const capture = await createCaptureWorkspace([], [], undefined, 'ready', 'missing');
  try {
    expect(capture.root.textContent).toContain("This conversation isn't available");
    expect(capture.root.textContent).not.toContain('Access unavailable');
    expect(capture.root.querySelector('.composer-dock')).toBeNull();
    expect(capture.calls.some(call => call.includes('section=archived'))).toBe(true);
  } finally {
    capture.fixture.destroy();
  }
});

it.each([401, 403] as const)(
  'clears earlier session names when a later saved-link page returns %i', async status => {
    const capture = await createCaptureWorkspace(
      [], [], undefined, 'ready', 'denied-page-two', true, false, 'missing', status);
    try {
      const chat = capture.fixture.componentInstance['chat'];
      expect(chat.denied()).toBe(true);
      expect(chat.conversations()).toEqual([]);
      expect(capture.root.textContent).not.toContain('Private client notes');
      expect(capture.root.textContent).toContain('You no longer have access');
    } finally {
      capture.fixture.destroy();
    }
  });

it('keeps saved rows when a socket resync read temporarily fails', async () => {
  const savedRow = { id: 'saved', position: 1, type: 'message.posted',
    time: '2026-10-04T10:00:00Z', data: { text: 'Keep this message', authorId: 'me' } };
  const capture = await createCaptureWorkspace([savedRow]);
  try {
    capture.setMessageStatus(503);
    const resync = { version: 1, topic: 'conversation', type: 'resync',
      conversationId: 'chat', position: 1, generation: 1 };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(resync) }));
    await vi.waitFor(() => expect(capture.fixture.componentInstance['chat'].historyFailure())
      .toBe(true));
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain('Keep this message');
    expect(capture.root.textContent).toContain('Showing what we loaded at');
    expect(capture.root.textContent).not.toContain('No messages were loaded');
    capture.rows.splice(0, 1, { ...savedRow, id: 'replacement',
      data: { text: 'Replacement message', authorId: 'me' } });
    capture.setMessageStatus(200);
    await capture.fixture.componentInstance['chat'].retryRead();
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain('Replacement message');
    expect(capture.root.textContent).not.toContain('Keep this message');
    expect(capture.fixture.componentInstance['chat'].rows()).toHaveLength(1);
  } finally {
    capture.fixture.destroy();
  }
});

it('hides the saved title from the unavailable heading tooltip', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.sessions.lookupFailed();
    capture.fixture.detectChanges();
    const heading = capture.root.querySelector('h1');
    expect(heading?.textContent).toContain('Unavailable');
    expect(heading?.getAttribute('title')).toBe('Unavailable');
  } finally {
    capture.fixture.destroy();
  }
});

it('offers Retry when a saved session list changes twice', async () => {
  const capture = await createCaptureWorkspace([], [], undefined, 'ready', 'changed-twice');
  try {
    expect(capture.root.textContent).toContain('Conversation list changed again');
    expect(capture.root.textContent).not.toContain('Could not load the conversation');
    expect(capture.root.querySelector('.error button')?.textContent).toContain('Retry');
    expect(capture.calls.filter(call => call.includes('section=recent'))).toHaveLength(2);
  } finally {
    capture.fixture.destroy();
  }
});

function isDisabledModeButton(button: HTMLButtonElement): boolean {
  return button.disabled;
}

function isStopButton(button: HTMLButtonElement): boolean {
  return button.textContent?.trim() === 'Stop';
}

function memoryModeButtons(root: HTMLElement): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>('.mode-choice button')];
}

it('flips the composer footnote to match the selected memory mode', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const footnote = capture.root.querySelector('.composer-footnote');
    expect(footnote?.textContent).toContain("this turn is not saved on the shared computer's disk");
    memoryModeButtons(capture.root)[1]!.click();
    capture.fixture.detectChanges();
    expect(footnote?.textContent).toContain(
      "This turn has no earlier context and writes to the shared computer's disk");
    expect(capture.root.querySelector('.composer-dock')?.textContent)
      .toContain('This turn has no earlier context');
    memoryModeButtons(capture.root)[0]!.click();
    capture.fixture.detectChanges();
    expect(footnote?.textContent).toContain("this turn is not saved on the shared computer's disk");
  } finally {
    capture.fixture.destroy();
  }
});

it('locks the mode of a queued memory-free message and retries that same command', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.chooseMemoryFree();
    capture.setMessageStatus(503);
    expect(await chat.send('Keep this mode')).toBe(false);
    capture.fixture.detectChanges();
    const buttons = memoryModeButtons(capture.root);
    expect(buttons.every(isDisabledModeButton)).toBe(true);
    expect(capture.root.textContent).toContain('Retry or discard the queued message first');
    buttons[0]!.click();
    chat.choosePrivate();
    expect(chat.executionMode()).toBe('memory_free');
    capture.setMessageStatus(200);
    expect(await chat.send('Keep this mode')).toBe(true);
    expect(capture.postBodies.at(-1)).toEqual(capture.postBodies.at(-2));
    expect(capture.postBodies.at(-1)).toMatchObject({ executionMode: 'memory_free' });
  } finally {
    capture.fixture.destroy();
  }
});

function recoveredTurnRows(state: 'lost' | 'done'): ChatRow[] {
  const rows: ChatRow[] = [
    { id: 'request', position: 1, type: 'message.posted', time: '2026-10-06T10:02:00Z',
      data: { authorId: 'me', text: 'My request' } },
  ];
  const type = state === 'lost' ? 'agent.output_lost' : 'agent.turn_completed';
  rows.push({ id: 'outcome', position: 2, type, time: '2026-10-06T10:03:01Z',
    data: { turnId: 'request' } });
  return rows;
}

it('shows the fresh-computer lost-request notice only for the affected last turn', async () => {
  const capture = await createCaptureWorkspace(recoveredTurnRows('done'), [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.computerRecovered.set(true);
    chat.computerLostAt.set('2026-10-06T10:03:00Z');
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("Your last request didn't complete");
    chat.transcript.replace(recoveredTurnRows('lost'));
    capture.fixture.detectChanges();
    expect(capture.root.textContent).toContain("Your last request didn't complete");
    chat.computerLostAt.set('2026-10-06T10:04:00Z');
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("Your last request didn't complete");
    chat.computerLostAt.set('2026-10-06T10:03:00Z');
    const later = recoveredTurnRows('done');
    later[0]!['id'] = 'later';
    later[0]!['position'] = 3;
    later[1]!['position'] = 4;
    later[1]!['data'] = { turnId: 'later' };
    const updatedRows = [...chat.rows(), ...later];
    chat.transcript.replace(updatedRows);
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("Your last request didn't complete");
    chat.transcript.replace([]);
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("Your last request didn't complete");
  } finally {
    capture.fixture.destroy();
  }
});

it('announces memory-free selection and focuses the composer from the notice', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const button = capture.root.querySelector<HTMLButtonElement>('oc-memory-free-notice button')!;
    button.focus();
    button.click();
    capture.fixture.detectChanges();
    expect(document.activeElement).toBe(capture.root.querySelector('#message'));
    expect(capture.fixture.componentInstance['chat'].announcement())
      .toBe('Memory-free selected. This turn has no earlier context and writes to the shared disk.');
  } finally {
    capture.fixture.destroy();
  }
});

it('announces recovery, explains it in personal chats and restores lost composer focus', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    const field = capture.root.querySelector<HTMLTextAreaElement>('#message')!;
    field.focus();
    const recovering = { version: 1, type: 'ready', topic: 'conversation',
      conversationId: 'chat', generation: 1, position: 0, computerState: 'recovering' };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(recovering) }));
    capture.fixture.detectChanges();
    expect(chat.announcement()).toBe('Your computer is recovering. Sending is paused.');
    expect(capture.root.textContent).toContain('Recovering your authorised context');
    document.body.tabIndex = -1;
    document.body.focus();
    expect(document.activeElement).toBe(document.body);
    const ready = { ...recovering, computerState: 'ready' };
    capture.socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(ready) }));
    capture.fixture.detectChanges();
    expect(chat.announcement()).toBe('Your computer is ready again. You can send.');
    expect(document.activeElement).toBe(field);
  } finally {
    capture.fixture.destroy();
  }
});

it('places recovery after the last reply and hides both Stop buttons', async () => {
  const capture = await createCaptureWorkspace([
    { id: 'request', position: 1, type: 'message.posted', time: '2026-10-06T10:02:00Z',
      data: { authorId: 'me', text: 'Work on this' } },
    { id: 'delta', position: 2, type: 'agent.message_delta', time: '2026-10-06T10:02:01Z',
      data: { turnId: 'request', messageId: 'reply', text: 'Partial reply' } },
  ], [], 'team', 'recovering');
  try {
    const notice = capture.root.querySelector('oc-recovery-notice')!;
    const lastReply = capture.root.querySelectorAll('article').item(1);
    expect(lastReply.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
    const stopButtons = [...capture.root.querySelectorAll('button')]
      .filter(isStopButton);
    expect(stopButtons).toHaveLength(0);
  } finally {
    capture.fixture.destroy();
  }
});

it('pauses queued Retry during recovery and keeps the pending message mode', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    capture.setMessageStatus(503);
    await chat.send('Wait for recovery');
    const before = capture.postBodies.length;
    chat.computer.set('recovering');
    capture.setMessageStatus(200);
    capture.fixture.detectChanges();
    const retry = capture.root.querySelector<HTMLButtonElement>('.connection-strip button')!;
    expect(retry.disabled).toBe(true);
    expect(retry.title).toContain('Sending is paused');
    expect(await chat.send('Wait for recovery')).toBe(false);
    expect(capture.postBodies).toHaveLength(before);
  } finally {
    capture.fixture.destroy();
  }
});

it('sends team turns privately by default and resets memory-free after a 200 receipt', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    expect(await chat.send('Default private')).toBe(true);
    expect(capture.postBodies.at(-1)).not.toHaveProperty('executionMode');
    chat.transcript.replace([]);
    chat.chooseMemoryFree();
    expect(await chat.send('One memory-free turn')).toBe(true);
    expect(capture.postBodies.at(-1)).toMatchObject({ executionMode: 'memory_free' });
    expect(chat.executionMode()).toBe('restricted');
    chat.transcript.replace([]);
    expect(await chat.send('Private again')).toBe(true);
    expect(capture.postBodies.at(-1)).not.toHaveProperty('executionMode');
    expect(capture.postBodies.at(-1)).not.toMatchObject({ id: requirePostedCommand(capture.postBodies.at(-2)).id });
  } finally {
    capture.fixture.destroy();
  }
});

it('omits executionMode in personal chats even when the mode signal is memory-free', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.chooseMemoryFree();
    expect(await chat.send('Personal request')).toBe(true);
    expect(capture.postBodies.at(-1)).not.toHaveProperty('executionMode');
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps partial lost output and counts only a genuinely completed turn as confirmed', async () => {
  // Start at 10:00 in the browser's local time zone and send UTC timestamps over the wire.
  const capture = await createCaptureWorkspace([
    { id: 'done', position: 1, type: 'message.posted', time: new Date('2026-10-06T10:00:00').toISOString(),
      data: { authorId: 'me', text: 'Earlier' } },
    { id: 'done-end', position: 2, type: 'agent.turn_completed', time: new Date('2026-10-06T10:01:00').toISOString(),
      data: { turnId: 'done' } },
    { id: 'lost', position: 3, type: 'message.posted', time: new Date('2026-10-06T10:02:00').toISOString(),
      data: { authorId: 'me', text: 'Later' } },
    { id: 'partial', position: 4, type: 'agent.message_delta', time: new Date('2026-10-06T10:02:01').toISOString(),
      data: { turnId: 'lost', messageId: 'reply', text: 'Partial answer' } },
    { id: 'lost-output', position: 5, type: 'agent.output_lost', time: new Date('2026-10-06T10:03:01').toISOString(),
      data: { turnId: 'lost' } },
    { id: 'lost-end', position: 6, type: 'agent.turn_completed', time: new Date('2026-10-06T10:04:00').toISOString(),
      data: { turnId: 'lost' } },
  ], [], 'team', 'recovering');
  try {
    expect(capture.root.textContent).toContain('Reply did not complete · partial reply kept');
    expect(capture.root.textContent).toContain('Your last confirmed turn was at 10:01');
    const chat = capture.fixture.componentInstance['chat'];
    const withoutCompletion = chat.rows().slice(0, -1);
    chat.transcript.replace(withoutCompletion);
    chat.computer.set('ready');
    capture.fixture.detectChanges();
    const stopButtons = [...capture.root.querySelectorAll('button')]
      .filter(isStopButton);
    expect(stopButtons).toHaveLength(0);
  } finally {
    capture.fixture.destroy();
  }
});

it('clears recovered state when switching chats before the new feed arrives', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.computerRecovered.set(true);
    chat.computerLostAt.set('2026-10-06T10:03:00Z');
    const selection = chat.select('another');
    expect(chat.computerRecovered()).toBe(false);
    expect(chat.computerLostAt()).toBe('');
    await selection;
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps typed text and a single pending command after a lost send reply', async () => {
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
    expect(capture.postBodies).toHaveLength(1);
    expect(field.value).toBe('Keep my words');
    const command = requirePostedCommand(capture.postBodies[0]);
    const statusRead = `GET /api/conversations/chat/changes/${command.id}`;
    expect(capture.calls.filter(call => call === statusRead)).toHaveLength(5);
    expect(capture.root.textContent).toContain(command.id);
    const chat = capture.fixture.componentInstance['chat'];
    await chat.select('another');
    chat.newSession();
    expect(chat.selected()).toBe('chat');
    expect(capture.postBodies).toHaveLength(1);
    expect(capture.root.textContent).toContain("We couldn't tell whether your message was recorded");
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps typed text on a refused send and does not report a healthy refresh as failed', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const field = typeWorkspaceMessage(capture, 'My draft');
    capture.setMessageStatus(400);
    capture.root.querySelector<HTMLButtonElement>('.send')!.click();
    await capture.fixture.whenStable();
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("couldn't tell whether");
    expect(field.value).toBe('My draft');
    capture.setMessageStatus(200);
    const chat = capture.fixture.componentInstance['chat'];
    chat.error.set('');
    expect(await chat.refresh()).toBe(true);
    expect(chat.error()).toBe('');
    expect(field.value).toBe('My draft');
  } finally {
    capture.fixture.destroy();
  }
});

it('checks a lost send reply with a 200 receipt and clears its pending command', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    const chat = capture.fixture.componentInstance['chat'];
    capture.setMessageStatus(0);
    expect(await chat.send('Already received')).toBe(false);
    const command = requirePostedCommand(capture.postBodies[0]);
    capture.confirmPendingMessage();
    expect(await chat.send('Already received')).toBe(true);
    expect(capture.postBodies).toHaveLength(1);
    expect(capture.calls).toContain(`GET /api/conversations/chat/changes/${command.id}`);
    expect(chat.queued()).toBe(false);
    chat.transcript.replace([]);
    capture.setMessageStatus(200);
    expect(await chat.send('Next message')).toBe(true);
    expect(capture.postBodies.at(-1)).not.toMatchObject({ id: command.id });
  } finally {
    capture.fixture.destroy();
  }
});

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

it('creates two fresh conversations in one visit with separate commands', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.newSession();
    expect(await chat.send('First new conversation')).toBe(true);
    chat.newSession();
    expect(await chat.send('Second new conversation')).toBe(true);
    const creates = capture.postBodies.filter(isConversationCreation);
    expect(creates).toHaveLength(2);
    expect(creates[1]!.conversationId).not.toBe(creates[0]!.conversationId);
    expect(creates[1]!.id).not.toBe(creates[0]!.id);
  } finally {
    capture.fixture.destroy();
  }
});

it('confirms a first send after its reply is lost and its status briefly returns 404', async () => {
  const capture = await createCaptureWorkspace();
  try {
    const chat = capture.fixture.componentInstance['chat'];
    chat.newSession();
    capture.setMessageStatus(0);
    const originalFetch = vi.mocked(fetch).getMockImplementation()!;
    const statusReads: { path: string; status: number }[] = [];
    async function brieflyMissing(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const path = input instanceof Request ? input.url : String(input);
      const reply = await originalFetch(input, init);
      if (path.includes('/changes/')) {
        statusReads.push({ path, status: reply.status });
        capture.fixture.detectChanges();
        expect(capture.root.textContent).not.toContain("couldn't tell whether");
        capture.confirmPendingMessage();
      }
      return reply;
    }
    vi.mocked(fetch).mockImplementation(brieflyMissing);
    const field = typeWorkspaceMessage(capture, 'First message');
    await capture.fixture.componentInstance['send'](field.value);
    capture.fixture.detectChanges();
    expect(capture.root.textContent).not.toContain("couldn't tell whether");
    expect(field.value).toBe('');
    expect(capture.postBodies).toHaveLength(2);
    const command = requirePostedCommand(capture.postBodies[1]);
    const statusPath = `/api/conversations/${chat.selected()}/changes/${command.id}`;
    expect(statusReads).toEqual([{ path: statusPath, status: 404 }, { path: statusPath, status: 200 }]);
  } finally {
    capture.fixture.destroy();
  }
});

it('keeps a message pending until its send returns a 200 receipt', async () => {
  const capture = await createCaptureWorkspace([], [], 'team');
  try {
    capture.setMessageStatus(202);
    const chat = capture.fixture.componentInstance['chat'];
    expect(await chat.send('Wait for the receipt')).toBe(false);
    expect(chat.queued()).toBe(true);
    expect(chat.turns()).toHaveLength(0);
  } finally {
    capture.fixture.destroy();
  }
});

async function loadsChatWithDeliveredUpload(outcome: string) {
  const rows = toolRows();
  const upload = { id: 'upload', position: rows.length + 1, type: 'file.uploaded',
    time: '2026-10-03T10:00:01Z', data: { conversationId: 'chat', fileId: 'file',
      uploadedBy: 'me', name: 'notes.txt', size: 5, mime: 'text/plain' } };
  rows.push(upload);
  const delivered = { id: 'delivered', position: rows.length + 1, type: 'file.delivered',
    time: '2026-10-03T10:00:02Z', data: { fileId: 'file', outcome } };
  rows.push(delivered);
  const capture = await createCaptureWorkspace(rows);
  expect(capture.root.textContent).not.toContain('Could not load the conversation');
  expect(capture.root.querySelector('.transcript .file-card')?.textContent).toContain('notes.txt');
  expect(capture.root.querySelector('.tool-line')).not.toBeNull();
}
it.each(['saved', 'kept_existing'])(
  'loads the workspace with legacy rows and an upload with outcome %s', loadsChatWithDeliveredUpload);
