import { z } from 'zod';
import { mountWorkspaceFixture } from '../../../test/support/workspace-fixture';
import { appendedChatResponse, typeWorkspaceMessage } from '../../../test/support/workspace-message';

function resetBrowser() {
  vi.restoreAllMocks();
  history.replaceState({}, '', '/');
}
afterEach(resetBrowser);

const baseChat = {
  conversationId: 'chat', assistantId: 'assistant', createdBy: 'me',
  createdAt: '2026-12-08T09:00:00Z', mode: 'agent_session', title: 'Monday’s customer meeting',
};
const sales = { ...baseChat, conversationId: 'sales', assistantId: 'helper',
  assistantKind: 'team', payingGroupId: 'sales-group', title: 'Weekly numbers' };
const creation = z.object({ conversationId: z.string() });

const messageFields = {
  id: z.string(),
  text: z.string(),
  attachmentIds: z.array(z.string()).optional(),
};
const messageCommand = z.object(messageFields).catchall(z.json());

async function mountDrafts() {
  const conversations = [baseChat, sales];
  let status = 200;
  const posts: z.infer<typeof messageCommand>[] = [];
  function setStatus(code: number) {
    status = code;
  }
  function serve(input: RequestInfo | URL, init?: RequestInit) {
    const url = input instanceof Request ? input.url : String(input);
    const path = new URL(url, location.origin).pathname;
    if (path === '/auth/me')
      return Promise.resolve(Response.json({ authenticated: true, user: { name: 'Sam' } }));
    if (path === '/api/chat')
      return Promise.resolve(Response.json({ memberId: 'me', assistantId: 'assistant' }));
    if (path === '/api/chat/groups/sales-group')
    {
      const group = { groupId: 'sales-group', name: 'Sales', position: 1, members: [] };
      return Promise.resolve(Response.json(group));
    }
    if (path === '/api/conversations')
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
      const feed = { rows: [], position: 0, generation: 1, computerState: 'ready' };
      return Promise.resolve(Response.json(feed));
    }
    return Promise.resolve(Response.json({}));
  }
  const capture = await mountWorkspaceFixture(serve);
  const workspace = capture.fixture.componentInstance;
  const chat = workspace['chat'];
  function loaded() {
    capture.fixture.detectChanges();
    expect(chat.selected()).toBe('chat');
    expect(chat.loading()).toBe(false);
  }
  await vi.waitFor(loaded);
  return { ...capture, workspace, chat, setStatus, posts };
}

async function isolateDrafts() {
  const view = await mountDrafts();
  try {
    const message = typeWorkspaceMessage(view, 'Personal note');
    await view.chat.select('sales');
    view.fixture.detectChanges();
    expect(message.value).toBe('');
    typeWorkspaceMessage(view, 'Team note');
    view.workspace['newSession']();
    view.fixture.detectChanges();
    expect(message.value).toBe('');
    await view.chat.select('chat');
    view.fixture.detectChanges();
    expect(message.value).toBe('Personal note');
    await view.chat.select('sales');
    view.fixture.detectChanges();
    expect(message.value).toBe('Team note');
    expect(view.posts).toEqual([]);
  } finally {
    view.fixture.destroy();
  }
}

async function clearAfterDenial() {
  const view = await mountDrafts();
  try {
    typeWorkspaceMessage(view, 'Personal note');
    view.chat.uploadBatch.start(new File(['hello'], 'private.txt'), 'chat');
    view.chat.uploadBatch.confirmed('private-file');
    view.chat.uploadBatch.uploading.set(false);
    await view.chat.select('sales');
    expect(view.chat.uploadBatch.chips()).toEqual([]);
    view.fixture.detectChanges();
    typeWorkspaceMessage(view, 'Team note');
    view.chat.clearAfterAccessChange();
    view.fixture.detectChanges();
    expect(view.workspace['draft']()).toBe('');
    expect(view.root.querySelector('#message')).toBeNull();
    expect(view.root.textContent).not.toContain('Personal note');
    view.chat.drafts.open('', 'chat');
    view.chat.uploadBatch.open('', 'chat');
    expect(view.chat.uploadBatch.chips()).toEqual([]);
    expect(view.workspace['draft']()).toBe('');
  } finally {
    view.fixture.destroy();
  }
}

async function keepLaterDraft(status: number) {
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
      expect(view.chat.queued()).toBe(true);
      view.fixture.detectChanges();
      expect(field.value).toBe('Initial question');
      expect(view.root.textContent).toContain('Your next draft is still here');
      await view.chat.select('sales');
      expect(view.chat.selected()).not.toBe('sales');
      view.setStatus(200);
      await view.workspace['send'](field.value);
      expect(view.posts[1]).toEqual(view.posts[0]);
    }
    view.fixture.detectChanges();
    expect(view.posts[0]).toMatchObject({ text: 'Initial question' });
    expect(field.value).toBe('My next thought');
    const created = view.chat.selected();
    view.workspace['newSession']();
    view.fixture.detectChanges();
    expect(field.value).toBe('');
    await view.chat.select(created);
    view.fixture.detectChanges();
    expect(field.value).toBe('My next thought');
  } finally {
    view.fixture.destroy();
  }
}

async function keepDraftOnUpload(outdated: boolean) {
  const view = await mountDrafts();
  try {
    function acknowledge(this: XMLHttpRequest) {
      Object.defineProperty(this, 'status', { value: 201 });
      const response = { fileId: 'file', scanWarning: outdated ? 'outdated' : undefined };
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
    expect(upload).toHaveBeenCalledOnce();
    expect(created).toBeTruthy();
    expect(field.value).toBe('Summarise this file');
    const warning = 'Virus protection is out of date. Ask an admin to update it.';
    const chip = view.root.querySelector('.attachment-chip')!;
    expect(chip.textContent?.includes(warning)).toBe(outdated);
    expect(chip.textContent).not.toContain('Retry upload');
    const delivery = { id: 'delivered', position: 1, type: 'file.delivered' as const,
      time: '2026-12-08T09:00:00Z', data: { fileId: 'file' } };
    view.chat.rows.set([delivery]);
    view.fixture.detectChanges();
    expect(view.chat.uploadBatch.readyIds()).toEqual(['file']);
    expect(chip.textContent).toContain('Ready');
    expect(chip.textContent?.includes(warning)).toBe(outdated);
    expect(view.chat.canSend(field.value)).toBe(true);
    view.workspace['newSession']();
    view.fixture.detectChanges();
    expect(field.value).toBe('');
    expect(view.chat.uploadBatch.chips()).toEqual([]);
    expect(view.root.textContent).not.toContain(warning);
    await view.chat.select(created);
    view.fixture.detectChanges();
    expect(field.value).toBe('Summarise this file');
    expect(view.root.querySelector('.attachment-chip')?.textContent).toContain('note.txt');
    expect(view.root.textContent?.includes(warning)).toBe(outdated);
    expect(view.chat.canSend(field.value)).toBe(false);
    view.chat.rows.set([delivery]);
    await view.workspace['send'](field.value);
    expect(view.posts).toHaveLength(1);
    expect(view.posts[0]).toMatchObject({ text: 'Summarise this file', attachmentIds: ['file'] });
    await view.chat.select('sales');
    await view.chat.select(created);
    expect(view.chat.uploadBatch.chips()).toEqual([]);
    expect(upload).toHaveBeenCalledOnce();
  } finally {
    view.fixture.destroy();
  }
}

async function removeRestoredFile() {
  const view = await mountDrafts();
  try {
    const batch = view.chat.uploadBatch;
    batch.start(new File(['hello'], 'remove.txt'), 'chat', 'remove');
    batch.confirmed('removed-file');
    batch.uploading.set(false);
    await view.chat.select('sales');
    await view.chat.select('chat');
    expect(batch.confirmedIds()).toEqual(['removed-file']);
    batch.remove('remove');
    await view.chat.select('sales');
    await view.chat.select('chat');
    expect(batch.chips()).toEqual([]);
  } finally {
    view.fixture.destroy();
  }
}

async function searchAndIdentify() {
  const view = await mountDrafts();
  try {
    view.workspace['desktop'].set(true);
    await view.chat.select('sales');
    view.fixture.detectChanges();
    expect(view.root.querySelector('.panel-scope')?.textContent).toContain('Shared assistant');
    const field = view.root.querySelector<HTMLInputElement>('#session-search')!;
    field.value = ' CUSTOMER ';
    field.dispatchEvent(new Event('input'));
    view.fixture.detectChanges();
    const dialog = view.root.querySelector('dialog.search-dialog')!;
    expect(dialog.textContent).toContain(baseChat.title);
    expect(dialog.textContent).not.toContain(sales.title);
    field.value = 'sales';
    field.dispatchEvent(new Event('input'));
    view.fixture.detectChanges();
    expect(dialog.textContent).toContain(sales.title);
    field.value = 'absent';
    field.dispatchEvent(new Event('input'));
    view.fixture.detectChanges();
    expect(dialog.textContent).toContain('No matching sessions');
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
