import { expect, it, vi } from 'vitest';
import type { ChatConversation } from '@opencrane/protocol';
import { DirectChatArchiveStore } from './archive.store';
import {
  failedChatChangeResponse, readStateCommand, savedChatChangeResponse,
} from '../../../../test/support/conversation-change';
import { appendedChatResponse } from '../../../../test/support/workspace-message';

const recent = {
  conversationId: 'chat', mode: 'group', participantIds: ['me', 'other'],
  createdBy: 'me', createdAt: '2026-10-14T00:00:00Z',
  joinEventId: 'join-one', archived: false, archivePosition: 0,
} satisfies ChatConversation;
const archived = { ...recent, archived: true, archivePosition: 12 };

function fixture() {
  const requests: { url: string; method: string; body?: ReturnType<typeof readStateCommand> }[] = [];
  let postReply = appendedChatResponse(12);
  let statusReply = savedChatChangeResponse({ status: 'appended', conversationId: 'chat', commandId: 'archive-id',
    type: 'conversation.archive_set', sequence: 12,
    projection: { content: 'current', iam: 'current' } });
  let row: ChatConversation = archived;
  function reloadRow(): Promise<ChatConversation> {
    return Promise.resolve(row);
  }
  const reload = vi.fn(reloadRow);
  const accessChanged = vi.fn();
  function archiveFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    let url: string;
    if (typeof input === 'string') url = input;
    else if (input instanceof Request) url = input.url;
    else url = input.href;
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string'
      ? readStateCommand(init.body) : undefined;
    if (body) requests.push({ url, method, body });
    else requests.push({ url, method });
    return Promise.resolve(method === 'POST' ? postReply : statusReply);
  }
  const fetcher = vi.fn(archiveFetch);
  const archive = new DirectChatArchiveStore(() => 'chat', () => true, reload, accessChanged, fetcher);
  archive.setRow(recent);
  return {
    archive, requests, reload, accessChanged,
    setPost(reply: Response) { postReply = reply; },
    setStatus(reply: Response) { statusReply = reply; },
    setRow(value: ChatConversation) { row = value; },
  };
}

it('sends one archive command with the saved row fields and waits for current', async () => {
  const test = fixture();
  test.setStatus(savedChatChangeResponse({ status: 'appended', conversationId: 'chat', commandId: 'archive-id',
    type: 'conversation.archive_set', sequence: 12,
    projection: { content: 'applying', iam: 'current' } }));
  await test.archive.change();
  await test.archive.change();
  expect(test.requests.filter(request => request.method === 'POST')).toHaveLength(1);
  const body = test.requests[0]?.body;
  expect(body).toMatchObject({ action: 'archive', archived: true, joinEventId: 'join-one',
    expectedArchivePosition: 0 });
  expect(body?.id).toEqual(expect.any(String));
  expect(test.archive.row()?.archived).toBe(false);
  expect(test.archive.notice()).toBe('Saved. Your list is still updating.');
  await test.archive.checkStatus();
  expect(test.requests.filter(request => request.method === 'POST')).toHaveLength(1);
  test.setStatus(savedChatChangeResponse({ status: 'appended', conversationId: 'chat', commandId: String(body?.id),
    type: 'conversation.archive_set', sequence: 12,
    projection: { content: 'current', iam: 'current' } }));
  await test.archive.checkStatus();
  expect(test.reload).toHaveBeenCalledOnce();
  expect(test.archive.row()?.archived).toBe(true);
  expect(test.archive.notice()).toBe('');
});

it('keeps one command after a lost reply, checks status, and retries only after 404', async () => {
  const test = fixture();
  test.setPost(failedChatChangeResponse(503));
  await test.archive.change();
  const firstBody = test.requests[0]?.body;
  expect(test.archive.notice()).toContain('reply');
  test.setStatus(failedChatChangeResponse(404));
  await test.archive.checkStatus();
  expect(test.archive.notice()).toBe('No record of this change yet.');
  test.setPost(appendedChatResponse(12));
  await test.archive.retry();
  expect(test.requests.filter(request => request.method === 'POST').map(request => request.body))
    .toEqual([firstBody, firstBody]);
});

it('refreshes after conflict, clears invalid commands and loses protected state on denial', async () => {
  const test = fixture();
  test.setPost(new Response('{"status":"refused"}', { status: 409 }));
  await test.archive.change();
  expect(test.reload).toHaveBeenCalledOnce();
  expect(test.archive.notice()).toContain('another device');
  expect(test.archive.row()?.archived).toBe(true);
  test.archive.setRow(recent);
  test.setPost(failedChatChangeResponse(400));
  await test.archive.change();
  expect(test.archive.commandId()).toBe('');
  test.setPost(failedChatChangeResponse(403));
  await test.archive.change();
  expect(test.accessChanged).toHaveBeenCalledOnce();
  expect(test.archive.row()).toBeUndefined();
});

it('ignores an older reply after the selected chat changes', async () => {
  const test = fixture();
  let finish: ((reply: Response) => void) | undefined;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  test.setPost(failedChatChangeResponse(503));
  const fetcher = vi.fn(() => pending);
  const archive = new DirectChatArchiveStore(() => 'other', () => true,
    test.reload, test.accessChanged, fetcher);
  archive.setRow({ ...recent, conversationId: 'other' });
  const change = archive.change();
  archive.setRow({ ...recent, conversationId: 'new' });
  finish?.(appendedChatResponse(12));
  await change;
  expect(archive.row()?.conversationId).toBe('new');
  expect(test.reload).not.toHaveBeenCalled();
});

it('checks an uncertain 425 without another POST and clears on denied status', async () => {
  const test = fixture();
  test.setPost(failedChatChangeResponse(425));
  await test.archive.change();
  expect(test.archive.commandId()).not.toBe('');
  test.setStatus(failedChatChangeResponse(401));
  await test.archive.checkStatus();
  expect(test.requests.filter(request => request.method === 'POST')).toHaveLength(1);
  expect(test.accessChanged).toHaveBeenCalledOnce();
  expect(test.archive.commandId()).toBe('');
  expect(test.archive.notice()).toBe('');
  expect(test.archive.row()).toBeUndefined();
});

it('unarchives using the archived row and announces the confirmed choice once', async () => {
  const test = fixture();
  test.archive.setRow(archived);
  test.setRow({ ...recent, archivePosition: 13 });
  await test.archive.change();
  expect(test.requests[0]?.body).toMatchObject({ archived: false, joinEventId: 'join-one',
    expectedArchivePosition: 12 });
  expect(test.archive.row()?.archived).toBe(false);
  expect(test.archive.notice())
    .toBe('You moved this conversation back to Recent. Only your list changed.');
});

it('releases a current command when a later archive choice is already in the server row', async () => {
  const test = fixture();
  test.setRow({ ...recent, archivePosition: 13 });
  await test.archive.change();
  expect(test.archive.row()?.archived).toBe(false);
  expect(test.archive.row()?.archivePosition).toBe(13);
  expect(test.archive.commandId()).toBe('');
  expect(test.archive.canChange()).toBe(true);
  expect(test.archive.notice()).toContain('Another device');
});

async function _keepsUnconfirmedArchive(): Promise<void>
{
  const test = fixture();
  test.setPost(new Response('{"status":"appended","sequence":0}'));
  await test.archive.change();
  expect(test.archive.canCheck()).toBe(true);
  expect(test.archive.canRetry()).toBe(false);
  expect(test.archive.row()?.archived).toBe(false);
  const original = test.archive.commandId();
  expect(original).toBeTruthy();
  test.setStatus(new Response('{"status":"appended"}'));
  await test.archive.checkStatus();
  expect(test.archive.commandId()).toBe(original);
  expect(test.archive.canRetry()).toBe(false);
  expect(test.requests).toHaveLength(2);
  expect(test.requests[1]?.method).toBe('GET');
}

it('retains the original archive command after malformed success and status replies',
  _keepsUnconfirmedArchive);
