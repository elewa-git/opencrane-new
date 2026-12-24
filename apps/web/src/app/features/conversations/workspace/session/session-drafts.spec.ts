import { assert } from 'vitest';
import { z } from 'zod';
import { mountWorkspaceFixture } from '../../../../../../test/support/conversations/workspace/workspace-fixture';
import {
  appendedChatResponse, messageCommand, savedFileReceipt, typeWorkspaceMessage,
} from '../../../../../../test/support/conversations/workspace-message';

const wire = {
  session: 'agent_session',
  team: 'team',
  identity: '/auth/me',
  context: '/api/chat',
  group: '/api/chat/groups/sales-group',
  list: '/api/conversations',
  ready: 'ready',
  delivered: 'file.delivered',
} as const;

function resetBrowser()
{
  vi.restoreAllMocks();
  history.replaceState({}, '', '/');
}
afterEach(resetBrowser);

const baseChat = {
  conversationId: 'chat', assistantId: 'assistant', createdBy: 'me',
  createdAt: '2026-12-08T09:00:00Z', mode: wire.session, title: 'Monday’s customer meeting',
};
const sales = { ...baseChat, conversationId: 'sales', assistantId: 'helper',
  assistantKind: wire.team, payingGroupId: 'sales-group', title: 'Weekly numbers' };
const creation = z.object({ conversationId: z.string() });

async function mountDrafts()
{
  const conversations = [baseChat, sales];
  let status = 200;
  const posts: z.infer<typeof messageCommand>[] = [];
  function setStatus(code: number)
  {
    status = code;
  }
  function serve(input: RequestInfo | URL, init?: RequestInit)
  {
    const url = input instanceof Request ? input.url : String(input);
    const path = new URL(url, location.origin).pathname;
    if (path === wire.identity)
      return Promise.resolve(Response.json({ authenticated: true, user: { name: 'Sam' } }));
    if (path === wire.context)
      return Promise.resolve(Response.json({ memberId: 'me', assistantId: 'assistant' }));
    if (path === wire.group)
    {
      const group = { groupId: 'sales-group', name: 'Sales', position: 1, members: [] };
      return Promise.resolve(Response.json(group));
    }
    if (path === wire.list)
    {
      if (init?.method === 'POST' && typeof init.body === 'string')
      {
        const row = creation.parse(JSON.parse(init.body));
        conversations.push({ ...baseChat, ...row });
        return Promise.resolve(appendedChatResponse(1));
      }
      return Promise.resolve(Response.json({ rows: conversations }));
    }
    if (path.endsWith('/approvals'))
      return Promise.resolve(Response.json({ cards: [], csrf: 'token' }));
    if (path.endsWith('/messages'))
    {
      if (init?.method === 'POST' && typeof init.body === 'string')
      {
        const posted = messageCommand.parse(JSON.parse(init.body));
        posts.push(posted);
        if (status === 200)
          return Promise.resolve(appendedChatResponse(2));
        return Promise.resolve(new Response('{}', { status }));
      }
      const feed = { rows: [], position: 0, generation: 1, computerState: wire.ready };
      return Promise.resolve(Response.json(feed));
    }
    return Promise.resolve(Response.json({}));
  }
  const capture = await mountWorkspaceFixture(serve);
  const workspace = capture.fixture.componentInstance;
  const chat = workspace['chat'];
  function loaded()
  {
    capture.fixture.detectChanges();
    assert.strictEqual(chat.selected(), 'chat');
    assert.strictEqual(chat.loading(), false);
  }
  await vi.waitFor(loaded);
  return { ...capture, workspace, chat, setStatus, posts };
}

async function isolateDrafts()
{
  const view = await mountDrafts();
  try {
    const message = typeWorkspaceMessage(view, 'Personal note');
    await view.chat.select('sales');
    view.fixture.detectChanges();
    assert.strictEqual(message.value, '');
    typeWorkspaceMessage(view, 'Team note');
    view.workspace['newSession']();
    view.fixture.detectChanges();
    assert.strictEqual(message.value, '');
    await view.chat.select('chat');
    view.fixture.detectChanges();
    assert.strictEqual(message.value, 'Personal note');
    await view.chat.select('sales');
    view.fixture.detectChanges();
    assert.strictEqual(message.value, 'Team note');
    assert.deepEqual(view.posts, []);
  } finally {
    view.fixture.destroy();
  }
}

async function clearAfterDenial()
{
  const view = await mountDrafts();
  try {
    typeWorkspaceMessage(view, 'Personal note');
    view.chat.uploadBatch.start(new File(['hello'], 'private.txt'), 'chat');
    view.chat.uploadBatch.confirmed('private-file');
    view.chat.uploadBatch.finish();
    await view.chat.select('sales');
    assert.deepEqual(view.chat.uploadBatch.chips(), []);
    view.fixture.detectChanges();
    typeWorkspaceMessage(view, 'Team note');
    view.chat.clearAfterAccessChange();
    view.fixture.detectChanges();
    assert.strictEqual(view.workspace['draft'](), '');
    assert.isNull(view.root.querySelector('#message'));
    assert.notInclude(view.root.textContent, 'Personal note');
    view.chat.drafts.open('', 'chat');
    view.chat.uploadBatch.open('', 'chat');
    assert.deepEqual(view.chat.uploadBatch.chips(), []);
    assert.strictEqual(view.workspace['draft'](), '');
  } finally {
    view.fixture.destroy();
  }
}

async function keepLaterDraft(status: number)
{
  const view = await mountDrafts();
  try {
    view.workspace['newSession']();
    view.fixture.detectChanges();
    view.setStatus(status);
    const field = typeWorkspaceMessage(view, 'Initial question');
    const sending = view.workspace['send'](field.value);
    typeWorkspaceMessage(view, 'My next thought');
    await sending;
    if (status !== 200) {
      assert.strictEqual(view.chat.queued(), true);
      view.fixture.detectChanges();
      assert.strictEqual(field.value, 'Initial question');
      assert.include(view.root.textContent, 'Your next draft is still here');
      await view.chat.select('sales');
      assert.notStrictEqual(view.chat.selected(), 'sales');
      view.setStatus(200);
      await view.workspace['send'](field.value);
      assert.deepEqual(view.posts[1], view.posts[0]);
    }
    view.fixture.detectChanges();
    assert.deepInclude(view.posts[0], { text: 'Initial question' });
    assert.strictEqual(field.value, 'My next thought');
    const created = view.chat.selected();
    view.workspace['newSession']();
    view.fixture.detectChanges();
    assert.strictEqual(field.value, '');
    await view.chat.select(created);
    view.fixture.detectChanges();
    assert.strictEqual(field.value, 'My next thought');
  } finally {
    view.fixture.destroy();
  }
}

async function keepDraftOnUpload(outdated: boolean)
{
  const view = await mountDrafts();
  try {
    function acknowledge(this: XMLHttpRequest)
    {
      Object.defineProperty(this, 'status', { value: 201 });
      const response = savedFileReceipt('file', 1, outdated);
      Object.defineProperty(this, 'responseText', { value: JSON.stringify(response) });
      this.dispatchEvent(new Event('load'));
    }
    const upload = vi.spyOn(XMLHttpRequest.prototype, 'send');
    upload.mockImplementation(acknowledge);
    view.workspace['newSession']();
    view.fixture.detectChanges();
    const field = typeWorkspaceMessage(view, 'Summarise this file');
    await view.chat.upload(new File(['hello'], 'note.txt'));
    view.fixture.detectChanges();
    const created = view.chat.selected();
    assert.lengthOf(upload.mock.calls, 1);
    assert.isOk(created);
    assert.strictEqual(field.value, 'Summarise this file');
    const warning = 'Virus protection is out of date. Ask an admin to update it.';
    const chip = view.root.querySelector('.attachment-chip')!;
    assert.strictEqual(chip.textContent?.includes(warning), outdated);
    assert.notInclude(chip.textContent, 'Retry upload');
    const delivery = { id: 'delivered', position: 1, type: wire.delivered,
      time: '2026-12-08T09:00:00Z', data: { fileId: 'file' } };
    view.chat.transcript.replace([delivery]);
    view.fixture.detectChanges();
    assert.deepEqual(view.chat.uploadBatch.readyIds(), ['file']);
    assert.include(chip.textContent, 'Ready');
    assert.strictEqual(chip.textContent?.includes(warning), outdated);
    assert.strictEqual(view.chat.canSend(field.value), true);
    view.workspace['newSession']();
    view.fixture.detectChanges();
    assert.strictEqual(field.value, '');
    assert.deepEqual(view.chat.uploadBatch.chips(), []);
    assert.notInclude(view.root.textContent, warning);
    await view.chat.select(created);
    view.fixture.detectChanges();
    assert.strictEqual(field.value, 'Summarise this file');
    assert.include(view.root.querySelector('.attachment-chip')?.textContent, 'note.txt');
    assert.strictEqual(view.root.textContent?.includes(warning), outdated);
    assert.strictEqual(view.chat.canSend(field.value), false);
    view.chat.transcript.replace([delivery]);
    await view.workspace['send'](field.value);
    assert.lengthOf(view.posts, 1);
    assert.deepInclude(view.posts[0], { text: 'Summarise this file', attachmentIds: ['file'] });
    await view.chat.select('sales');
    await view.chat.select(created);
    assert.deepEqual(view.chat.uploadBatch.chips(), []);
    assert.lengthOf(upload.mock.calls, 1);
  } finally {
    view.fixture.destroy();
  }
}

async function removeRestoredFile()
{
  const view = await mountDrafts();
  try {
    const batch = view.chat.uploadBatch;
    batch.start(new File(['hello'], 'remove.txt'), 'chat', 'remove');
    batch.confirmed('removed-file');
    batch.finish();
    await view.chat.select('sales');
    await view.chat.select('chat');
    assert.deepEqual(batch.confirmedIds(), ['removed-file']);
    batch.remove('remove');
    await view.chat.select('sales');
    await view.chat.select('chat');
    assert.deepEqual(batch.chips(), []);
  } finally {
    view.fixture.destroy();
  }
}

async function searchAndIdentify()
{
  const view = await mountDrafts();
  try {
    view.workspace['view'].resized(1100);
    await view.chat.select('sales');
    view.fixture.detectChanges();
    assert.include(view.root.querySelector('.panel-scope')?.textContent, 'Shared assistant');
    const field = view.root.querySelector<HTMLInputElement>('#session-search')!;
    field.value = ' CUSTOMER ';
    field.dispatchEvent(new Event('input'));
    view.fixture.detectChanges();
    const dialog = view.root.querySelector('dialog.search-dialog')!;
    assert.include(dialog.textContent, baseChat.title);
    assert.notInclude(dialog.textContent, sales.title);
    field.value = 'sales';
    field.dispatchEvent(new Event('input'));
    view.fixture.detectChanges();
    assert.include(dialog.textContent, sales.title);
    field.value = 'absent';
    field.dispatchEvent(new Event('input'));
    view.fixture.detectChanges();
    assert.include(dialog.textContent, 'No matching sessions');
  } finally {
    view.fixture.destroy();
  }
}

it('keeps personal, shared and new drafts separate on this page', isolateDrafts);
it('clears private words when access changes', clearAfterDenial);
it.each([200, 425])('keeps later edits after a first send returns %i', keepLaterDraft);
it.each([false, true])('keeps the draft and warning until delivery and send, outdated list = %s',
  keepDraftOnUpload);
it('discards an attachment removed from a restored draft', removeRestoredFile);
it('finds loaded titles and ids and labels shared assistants', searchAndIdentify);
