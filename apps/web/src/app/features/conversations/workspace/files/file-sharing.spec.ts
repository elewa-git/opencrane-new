import { assert } from 'vitest';
import type { z } from 'zod';

import { emptyApprovalPage, mountWorkspaceFixture } from '../../../../../../test/support/conversations/workspace/workspace-fixture';
import { appendedChatResponse, messageCommand } from '../../../../../../test/support/conversations/workspace-message';

const wire = {
  session: 'agent_session',
  open: 'open',
  delta: 'agent.message_delta',
  completed: 'agent.turn_completed',
  message: 'message.posted',
  member: '/auth/me',
  chat: '/api/chat',
  list: '/api/conversations',
  ready: 'ready',
  closed: 'conversation.closed',
} as const;

const time = '2026-11-28T05:00:00Z';
const conversation = {
  conversationId: 'chat', assistantId: 'assistant', createdBy: 'me',
  createdAt: time, mode: wire.session, status: wire.open,
};
const filePath = '/workspace/notes/Meet_Aster.html';
const reply = {
  id: 'reply', position: 2, type: wire.delta, time,
  data: { turnId: 'question', messageId: 'answer', text: `[My slides](${filePath})` },
};
const completed = {
  id: 'done', position: 3, type: wire.completed, time,
  data: { turnId: 'question' },
};
const question = {
  id: 'question', position: 1, type: wire.message, time,
  data: { authorId: 'me', text: 'Make slides introducing yourself' },
};

async function mountWorkspace()
{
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
  function workspaceReply(input: RequestInfo | URL, init?: RequestInit): Response
  {
    const url = input instanceof Request ? input.url : String(input);
    const path = new URL(url, location.origin).pathname;
    if (path.endsWith('/approvals'))
      return emptyApprovalPage();
    if (path === wire.member)
      return Response.json({ authenticated: true, user: { name: 'Sam' } });
    if (path === wire.chat)
      return Response.json({ memberId: 'me', assistantId: 'assistant' });
    if (path === wire.list)
      return Response.json({ rows: [conversation] });
    if (path.includes('/changes/'))
      return new Response('{}', { status: 404 });
    if (path.includes('/messages')) {
      if (init?.method === 'POST')
        return saveMessage(init);
      const feed = { rows: [question, reply, completed], position: 3,
        generation: 1, computerState: wire.ready };
      return Response.json(feed);
    }
    return Response.json({});
  }

  /** Supply the asynchronous fetch interface expected by the workspace fixture. */
  function readRequest(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    return Promise.resolve(workspaceReply(input, init));
  }

  function setResponseStatus(status: number)
  {
    responseStatus = status;
  }
  const { fixture, root } = await mountWorkspaceFixture(readRequest);
  function replyLoaded()
  {
    fixture.detectChanges();
    assert.include(root.querySelector('.workspace-file-note')?.textContent, 'Meet_Aster.html');
  }
  await vi.waitFor(replyLoaded);
  const share = root.querySelector<HTMLButtonElement>('.workspace-file-share');
  const shareLabel = share?.textContent;
  assert.strictEqual(shareLabel?.trim(), 'Share');
  if (!share) {
    throw new Error('Missing Share action');
  }
  return { fixture, root, share, posted, setResponseStatus };
}

function restoreBrowser()
{
  vi.restoreAllMocks();
  history.replaceState({}, '', '/');
}

afterEach(restoreBrowser);

async function requestsFileInOneStep()
{
  const context = await mountWorkspace();
  assert.include(context.root.textContent, 'Meet_Aster.html — not shared by the agent.');
  assert.strictEqual(context.share.getAttribute('aria-label'), 'Share Meet_Aster.html');
  assert.isNull(context.root.querySelector('oc-conversation-file-card'));
  context.share.click();
  context.share.click();
  await context.fixture.whenStable();
  assert.lengthOf(context.posted, 1);
  assert.strictEqual(context.fixture.componentInstance['draft'](), '');
  assert.strictEqual(context.fixture.componentInstance['chat'].error(), '');
  const request = { text: `Please share a fresh copy of "${filePath}" in this chat.` };
  assert.deepInclude(context.posted[0], request);
  assert.isNull(context.root.querySelector('oc-conversation-file-card'));
  context.fixture.destroy();
}

it('asks the assistant to share a fresh copy with one click, without inventing a file card',
  requestsFileInOneStep);

async function protectsDraftAndAttachments()
{
  const context = await mountWorkspace();
  const workspace = context.fixture.componentInstance;
  workspace['chat'].drafts.edit('My unfinished question');
  context.fixture.detectChanges();
  assert.strictEqual(context.share.disabled, true);
  context.share.click();
  assert.lengthOf(context.posted, 0);
  assert.strictEqual(workspace['draft'](), 'My unfinished question');
  workspace['chat'].drafts.edit('');
  const batch = workspace['chat'].uploadBatch;
  batch.start(new File(['Notes'], 'notes.txt'), 'chat', 'upload');
  batch.confirmed('file');
  context.fixture.detectChanges();
  assert.strictEqual(context.share.disabled, true);
  context.share.click();
  assert.lengthOf(context.posted, 0);
  context.fixture.destroy();
}

it('keeps an unfinished draft and prepared attachments out of the Share request',
  protectsDraftAndAttachments);

async function blocksUnavailableSessions()
{
  const context = await mountWorkspace();
  const chat = context.fixture.componentInstance['chat'];
  assert.strictEqual(chat.canSend('Share'), true);
  chat.progress.updateComputer('recovering');
  assert.strictEqual(chat.canSend('Share'), false);
  assert.strictEqual(await chat.send('Share'), false);
  assert.lengthOf(context.posted, 0);
  context.fixture.detectChanges();
  assert.strictEqual(context.share.disabled, true);
  context.share.click();
  assert.lengthOf(context.posted, 0);
  chat.progress.updateComputer(wire.ready);
  assert.strictEqual(chat.canSend('Share'), true);
  const rows = chat.rows();
  const closed = { id: 'close', position: 4, type: wire.closed, time,
    data: { conversationId: 'chat', closedBy: 'me' } };
  chat.transcript.replace([...rows, closed]);
  assert.strictEqual(chat.canSend('Share'), false);
  assert.strictEqual(await chat.send('Share'), false);
  assert.lengthOf(context.posted, 0);
  context.fixture.detectChanges();
  assert.strictEqual(context.share.disabled, true);
  context.share.click();
  assert.lengthOf(context.posted, 0);
  context.fixture.destroy();
}

it('keeps Share disabled during recovery and after the session closes', blocksUnavailableSessions);

async function keepsRefusedRequestVisible()
{
  const context = await mountWorkspace();
  context.setResponseStatus(403);
  context.share.click();
  await context.fixture.whenStable();
  const chat = context.fixture.componentInstance['chat'];
  assert.lengthOf(context.posted, 1);
  assert.strictEqual(chat.denied(), true);
  assert.strictEqual(chat.busy(), false);
  assert.isUndefined(chat.active());
  assert.strictEqual(chat.canSend('Share'), false);
  assert.strictEqual(await chat.send('Share'), false);
  assert.lengthOf(context.posted, 1);
  context.fixture.detectChanges();
  assert.include(context.root.textContent, 'You no longer have access');
  assert.isNull(context.root.querySelector('oc-conversation-file-card'));
  context.fixture.destroy();
}

it('shows an access refusal without claiming the file was shared', keepsRefusedRequestVisible);

async function retriesTheSameShareRequest()
{
  const context = await mountWorkspace();
  context.setResponseStatus(503);
  context.share.click();
  await context.fixture.whenStable();
  const workspace = context.fixture.componentInstance;
  function requestQueued()
  {
    context.fixture.detectChanges();
    assert.strictEqual(workspace['chat'].queued(), true);
    assert.strictEqual(workspace['chat'].busy(), false);
  }
  await vi.waitFor(requestQueued, { timeout: 3_000 });
  assert.include(workspace['draft'](), 'Please share a fresh copy of');
  assert.strictEqual(context.share.disabled, true);
  context.setResponseStatus(200);
  const retry = context.root.querySelector<HTMLButtonElement>('.composer-dock .connection-strip button');
  assert.strictEqual(retry?.textContent, 'Retry');
  retry?.click();
  function requestSent()
  {
    assert.lengthOf(context.posted, 2);
    assert.strictEqual(workspace['draft'](), '');
  }
  await vi.waitFor(requestSent);
  assert.deepEqual(context.posted[1], context.posted[0]);
  context.fixture.destroy();
}

it('keeps a failed Share request visible and retries the original message once',
  retriesTheSameShareRequest);

async function blocksDeniedSessionBeforeSending()
{
  const context = await mountWorkspace();
  const chat = context.fixture.componentInstance['chat'];
  assert.strictEqual(chat.canSend('Share'), true);
  // Keep the loaded assistant so this proves the access guard independently of refusal cleanup.
  chat.clearAfterAccessChange();
  assert.strictEqual(chat.canSend('Share'), false);
  assert.strictEqual(await chat.send('Share'), false);
  assert.lengthOf(context.posted, 0);
  context.fixture.destroy();
}

it('refuses a direct send once access is denied, even with a loaded assistant',
  blocksDeniedSessionBeforeSending);
