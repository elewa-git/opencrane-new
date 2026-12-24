import type { z } from 'zod';

import { emptyApprovalPage, mountWorkspaceFixture } from '../../../../../../test/support/workspace-fixture';
import { appendedChatResponse, messageCommand } from '../../../../../../test/support/workspace-message';

const time = '2026-11-28T05:00:00Z';
const conversation = {
  conversationId: 'chat', assistantId: 'assistant', createdBy: 'me',
  createdAt: time, mode: 'agent_session', status: 'open',
};
const filePath = '/workspace/notes/Meet_Aster.html';
const reply = {
  id: 'reply', position: 2, type: 'agent.message_delta', time,
  data: { turnId: 'question', messageId: 'answer', text: `[My slides](${filePath})` },
};
const completed = {
  id: 'done', position: 3, type: 'agent.turn_completed', time,
  data: { turnId: 'question' },
};
const question = {
  id: 'question', position: 1, type: 'message.posted', time,
  data: { authorId: 'me', text: 'Make slides introducing yourself' },
};

async function mountWorkspace() {
  const posted: z.infer<typeof messageCommand>[] = [];
  let responseStatus = 200;

  /** Keep the same command in the retry assertion and return a receipt only on success. */
  function saveMessage(init: RequestInit): Response
  {
    if (typeof init.body !== 'string')
      throw new Error('Expected a JSON message');
    const message = messageCommand.parse(JSON.parse(init.body));
    posted.push(message);
    if (responseStatus === 200)
      return appendedChatResponse(completed.position + 1);
    return new Response('{}', { status: responseStatus });
  }

  /** Serve the completed turn that offers the member a fresh copy. */
  function workspaceReply(input: RequestInfo | URL, init?: RequestInit): Response {
    const url = input instanceof Request ? input.url : String(input);
    const path = new URL(url, location.origin).pathname;
    if (path.endsWith('/approvals'))
      return emptyApprovalPage();
    if (path === '/auth/me')
      return Response.json({ authenticated: true, user: { name: 'Sam' } });
    if (path === '/api/chat')
      return Response.json({ memberId: 'me', assistantId: 'assistant' });
    if (path === '/api/conversations')
      return Response.json({ rows: [conversation] });
    if (path.includes('/changes/'))
      return new Response('{}', { status: 404 });
    if (path.includes('/messages')) {
      if (init?.method === 'POST')
        return saveMessage(init);
      const feed = { rows: [question, reply, completed], position: 3,
        generation: 1, computerState: 'ready' };
      return Response.json(feed);
    }
    return Response.json({});
  }

  /** Supply the asynchronous fetch interface expected by the workspace fixture. */
  function readRequest(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    return Promise.resolve(workspaceReply(input, init));
  }

  function setResponseStatus(status: number) {
    responseStatus = status;
  }
  const { fixture, root } = await mountWorkspaceFixture(readRequest);
  function replyLoaded() {
    fixture.detectChanges();
    expect(root.querySelector('.workspace-file-note')?.textContent)
      .toContain('Meet_Aster.html');
  }
  await vi.waitFor(replyLoaded);
  const share = root.querySelector<HTMLButtonElement>('.workspace-file-share');
  const shareLabel = share?.textContent;
  expect(shareLabel?.trim()).toBe('Share');
  if (!share) {
    throw new Error('Missing Share action');
  }
  return { fixture, root, share, posted, setResponseStatus };
}

function restoreBrowser() {
  vi.restoreAllMocks();
  history.replaceState({}, '', '/');
}

afterEach(restoreBrowser);

async function requestsFileInOneStep() {
  const context = await mountWorkspace();
  expect(context.root.textContent).toContain('Meet_Aster.html — not shared by the agent.');
  expect(context.share.getAttribute('aria-label')).toBe('Share Meet_Aster.html');
  expect(context.root.querySelector('oc-conversation-file-card')).toBeNull();
  context.share.click();
  context.share.click();
  await context.fixture.whenStable();
  expect(context.posted).toHaveLength(1);
  expect(context.fixture.componentInstance['draft']()).toBe('');
  expect(context.fixture.componentInstance['chat'].error()).toBe('');
  const request = { text: `Please share a fresh copy of "${filePath}" in this chat.` };
  expect(context.posted[0]).toMatchObject(request);
  expect(context.root.querySelector('oc-conversation-file-card')).toBeNull();
  context.fixture.destroy();
}

it('asks the assistant to share a fresh copy with one click, without inventing a file card',
  requestsFileInOneStep);

async function protectsDraftAndAttachments() {
  const context = await mountWorkspace();
  const workspace = context.fixture.componentInstance;
  workspace['chat'].drafts.edit('My unfinished question');
  context.fixture.detectChanges();
  expect(context.share.disabled).toBe(true);
  context.share.click();
  expect(context.posted).toHaveLength(0);
  expect(workspace['draft']()).toBe('My unfinished question');
  workspace['chat'].drafts.edit('');
  const batch = workspace['chat'].uploadBatch;
  batch.start(new File(['Notes'], 'notes.txt'), 'chat', 'upload');
  batch.confirmed('file');
  context.fixture.detectChanges();
  expect(context.share.disabled).toBe(true);
  context.share.click();
  expect(context.posted).toHaveLength(0);
  context.fixture.destroy();
}

it('keeps an unfinished draft and prepared attachments out of the Share request',
  protectsDraftAndAttachments);

async function blocksUnavailableSessions() {
  const context = await mountWorkspace();
  const chat = context.fixture.componentInstance['chat'];
  expect(chat.canSend('Share')).toBe(true);
  chat.progress.updateComputer('recovering');
  expect(chat.canSend('Share')).toBe(false);
  expect(await chat.send('Share')).toBe(false);
  expect(context.posted).toHaveLength(0);
  context.fixture.detectChanges();
  expect(context.share.disabled).toBe(true);
  context.share.click();
  expect(context.posted).toHaveLength(0);
  chat.progress.updateComputer('ready');
  expect(chat.canSend('Share')).toBe(true);
  const rows = chat.rows();
  const closed = { id: 'close', position: 4, type: 'conversation.closed' as const, time,
    data: { conversationId: 'chat', closedBy: 'me' } };
  chat.transcript.replace([...rows, closed]);
  expect(chat.canSend('Share')).toBe(false);
  expect(await chat.send('Share')).toBe(false);
  expect(context.posted).toHaveLength(0);
  context.fixture.detectChanges();
  expect(context.share.disabled).toBe(true);
  context.share.click();
  expect(context.posted).toHaveLength(0);
  context.fixture.destroy();
}

it('keeps Share disabled during recovery and after the session closes', blocksUnavailableSessions);

async function keepsRefusedRequestVisible() {
  const context = await mountWorkspace();
  context.setResponseStatus(403);
  context.share.click();
  await context.fixture.whenStable();
  const chat = context.fixture.componentInstance['chat'];
  expect(context.posted).toHaveLength(1);
  expect(chat.denied()).toBe(true);
  expect(chat.busy()).toBe(false);
  expect(chat.active()).toBeUndefined();
  expect(chat.canSend('Share')).toBe(false);
  expect(await chat.send('Share')).toBe(false);
  expect(context.posted).toHaveLength(1);
  context.fixture.detectChanges();
  expect(context.root.textContent).toContain('You no longer have access');
  expect(context.root.querySelector('oc-conversation-file-card')).toBeNull();
  context.fixture.destroy();
}

it('shows an access refusal without claiming the file was shared', keepsRefusedRequestVisible);

async function retriesTheSameShareRequest() {
  const context = await mountWorkspace();
  context.setResponseStatus(503);
  context.share.click();
  await context.fixture.whenStable();
  const workspace = context.fixture.componentInstance;
  function requestQueued() {
    context.fixture.detectChanges();
    expect(workspace['chat'].queued()).toBe(true);
    expect(workspace['chat'].busy()).toBe(false);
  }
  await vi.waitFor(requestQueued, { timeout: 3_000 });
  expect(workspace['draft']()).toContain('Please share a fresh copy of');
  expect(context.share.disabled).toBe(true);
  context.setResponseStatus(200);
  const retry = context.root.querySelector<HTMLButtonElement>('.composer-dock .connection-strip button');
  expect(retry?.textContent).toBe('Retry');
  retry?.click();
  function requestSent() {
    expect(context.posted).toHaveLength(2);
    expect(workspace['draft']()).toBe('');
  }
  await vi.waitFor(requestSent);
  expect(context.posted[1]).toEqual(context.posted[0]);
  context.fixture.destroy();
}

it('keeps a failed Share request visible and retries the original message once',
  retriesTheSameShareRequest);

async function blocksDeniedSessionBeforeSending() {
  const context = await mountWorkspace();
  const chat = context.fixture.componentInstance['chat'];
  expect(chat.canSend('Share')).toBe(true);
  // Keep the loaded assistant so this proves the access guard independently of refusal cleanup.
  chat.clearAfterAccessChange();
  expect(chat.canSend('Share')).toBe(false);
  expect(await chat.send('Share')).toBe(false);
  expect(context.posted).toHaveLength(0);
  context.fixture.destroy();
}

it('refuses a direct send once access is denied, even with a loaded assistant',
  blocksDeniedSessionBeforeSending);
