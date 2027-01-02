import { assert, it, vi } from 'vitest';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import {
  failedChatChangeResponse, readStateCommand, savedChatChangeResponse,
} from '../../../../test/support/conversations/conversation-change';
import { appendedChatResponse } from '../../../../test/support/conversations/workspace-message';
import { deferredReply } from '../../../../test/support/deferred-reply';
import { DirectChatArchiveStore } from './archive.store';

const wire = {
  archive: 'archive',
  archived: 'conversation.archive_set',
  appended: 'appended',
  group: 'group',
  post: 'POST',
  get: 'GET',
} as const;

type ArchiveRequest = {
  url: string;
  method: string;
  body?: ReturnType<typeof readStateCommand>;
};

function submitted(request: ArchiveRequest): boolean
{
  return request.method === wire.post;
}

function submittedBody(request: ArchiveRequest)
{
  return request.body;
}

function selectedChat()
{
  return 'chat';
}

function otherChat()
{
  return 'other';
}

function readable()
{
  return true;
}

const recent = {
  conversationId: 'chat', mode: wire.group, participantIds: ['me', 'other'],
  createdBy: 'me', createdAt: '2026-10-14T00:00:00Z',
  joinEventId: 'join-one', archived: false, archivePosition: 0,
} satisfies ChatConversation;
const archived = { ...recent, archived: true, archivePosition: 12 };

function fixture()
{
  const requests: ArchiveRequest[] = [];
  let postReply = appendedChatResponse(12);
  let statusReply = savedChatChangeResponse({ status: wire.appended, conversationId: 'chat', commandId: 'archive-id',
    type: wire.archived, sequence: 12,
    projection: { content: 'current', iam: 'current' } });
  let row: ChatConversation = archived;
  function reloadRow(): Promise<ChatConversation>
  {
    return Promise.resolve(row);
  }
  const reload = vi.fn(reloadRow);
  const accessChanged = vi.fn();
  function archiveFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    let url: string;
    if (typeof input === 'string')
      url = input;
    else if (input instanceof Request)
      url = input.url;
    else
      url = input.href;
    const method = init?.method ?? wire.get;
    const body = typeof init?.body === 'string'
      ? readStateCommand(init.body) : undefined;
    if (body)
      requests.push({ url, method, body });
    else
      requests.push({ url, method });
    return Promise.resolve(method === wire.post ? postReply : statusReply);
  }
  const fetcher = vi.fn(archiveFetch);
  const archive = new DirectChatArchiveStore(
    selectedChat, readable, reload, accessChanged, fetcher,
  );
  archive.setRow(recent);
  return {
    archive, requests, reload, accessChanged,
    setPost(reply: Response)
    {
      postReply = reply;
    },
    setStatus(reply: Response)
    {
      statusReply = reply;
    },
    setRow(value: ChatConversation)
    {
      row = value;
    },
  };
}

async function savedArchiveWaitsForProjection(): Promise<void>
{
  const test = fixture();
  test.setStatus(savedChatChangeResponse({ status: wire.appended, conversationId: 'chat', commandId: 'archive-id',
    type: wire.archived, sequence: 12,
    projection: { content: 'applying', iam: 'current' } }));
  await test.archive.change();
  await test.archive.change();
  assert.lengthOf(test.requests.filter(submitted), 1);
  const body = test.requests[0]?.body;
  assert.isDefined(body);
  assert.strictEqual(body.action, wire.archive);
  assert.include(body, { archived: true, joinEventId: 'join-one', expectedArchivePosition: 0 });
  assert.isString(body?.id);
  assert.strictEqual(test.archive.row()?.archived, false);
  assert.strictEqual(test.archive.notice(), 'Saved. Your list is still updating.');
  await test.archive.checkStatus();
  assert.lengthOf(test.requests.filter(submitted), 1);
  test.setStatus(savedChatChangeResponse({ status: wire.appended, conversationId: 'chat', commandId: String(body?.id),
    type: wire.archived, sequence: 12,
    projection: { content: 'current', iam: 'current' } }));
  await test.archive.checkStatus();
  assert.lengthOf(test.reload.mock.calls, 1);
  assert.strictEqual(test.archive.row()?.archived, true);
  assert.strictEqual(test.archive.notice(), '');
}
it('sends one archive command with the saved row fields and waits for current',
  savedArchiveWaitsForProjection);

async function lostReplyWaitsForCheck(): Promise<void>
{
  const test = fixture();
  test.setPost(failedChatChangeResponse(503));
  await test.archive.change();
  const firstBody = test.requests[0]?.body;
  assert.include(test.archive.notice(), 'reply');
  test.setStatus(failedChatChangeResponse(404));
  await test.archive.checkStatus();
  assert.strictEqual(test.archive.notice(), 'No record of this change yet.');
  test.setPost(appendedChatResponse(12));
  await test.archive.retry();
  const posts = test.requests.filter(submitted);
  const bodies = posts.map(submittedBody);
  assert.deepEqual(bodies, [firstBody, firstBody]);
}
it('keeps one command after a lost reply, checks status, and retries only after 404',
  lostReplyWaitsForCheck);

async function conflictRefreshesChoice(): Promise<void>
{
  const test = fixture();
  test.setPost(new Response('{"status":"refused"}', { status: 409 }));
  await test.archive.change();
  assert.lengthOf(test.reload.mock.calls, 1);
  assert.include(test.archive.notice(), 'another device');
  assert.strictEqual(test.archive.row()?.archived, true);
  test.archive.setRow(recent);
  test.setPost(failedChatChangeResponse(400));
  await test.archive.change();
  assert.strictEqual(test.archive.commandId(), '');
  test.setPost(failedChatChangeResponse(403));
  await test.archive.change();
  assert.lengthOf(test.accessChanged.mock.calls, 1);
  assert.isUndefined(test.archive.row());
}
it('refreshes after conflict, clears invalid commands and loses protected state on denial',
  conflictRefreshesChoice);

async function selectionDiscardsOldReply(): Promise<void>
{
  const test = fixture();
  const pending = deferredReply();
  function awaitReply()
  {
    return pending.promise;
  }
  const fetcher = vi.fn(awaitReply);
  const archive = new DirectChatArchiveStore(
    otherChat, readable, test.reload, test.accessChanged, fetcher,
  );
  archive.setRow({ ...recent, conversationId: 'other' });
  const change = archive.change();
  archive.setRow({ ...recent, conversationId: 'new' });
  pending.release(appendedChatResponse(12));
  await change;
  assert.strictEqual(archive.row()?.conversationId, 'new');
  assert.lengthOf(test.reload.mock.calls, 0);
}
it('ignores an older reply after the selected chat changes',
  selectionDiscardsOldReply);

async function applyingAvoidsAnotherPost(): Promise<void>
{
  const test = fixture();
  test.setPost(failedChatChangeResponse(425));
  await test.archive.change();
  assert.notStrictEqual(test.archive.commandId(), '');
  test.setStatus(failedChatChangeResponse(401));
  await test.archive.checkStatus();
  assert.lengthOf(test.requests.filter(submitted), 1);
  assert.lengthOf(test.accessChanged.mock.calls, 1);
  assert.strictEqual(test.archive.commandId(), '');
  assert.strictEqual(test.archive.notice(), '');
  assert.isUndefined(test.archive.row());
}
it('checks an uncertain 425 without another POST and clears on denied status',
  applyingAvoidsAnotherPost);

async function restoresRecentChoice(): Promise<void>
{
  const test = fixture();
  test.archive.setRow(archived);
  test.setRow({ ...recent, archivePosition: 13 });
  await test.archive.change();
  const body = test.requests[0]?.body;
  assert.isDefined(body);
  assert.include(body, { archived: false, joinEventId: 'join-one', expectedArchivePosition: 12 });
  assert.strictEqual(test.archive.row()?.archived, false);
  const restored = 'You moved this conversation back to Recent. Only your list changed.';
  assert.strictEqual(test.archive.notice(), restored);
}
it('unarchives using the archived row and announces the confirmed choice once',
  restoresRecentChoice);

async function laterChoiceWins(): Promise<void>
{
  const test = fixture();
  test.setRow({ ...recent, archivePosition: 13 });
  await test.archive.change();
  assert.strictEqual(test.archive.row()?.archived, false);
  assert.strictEqual(test.archive.row()?.archivePosition, 13);
  assert.strictEqual(test.archive.commandId(), '');
  assert.strictEqual(test.archive.canChange(), true);
  assert.include(test.archive.notice(), 'Another device');
}
it('releases a current command when a later archive choice is already in the server row',
  laterChoiceWins);

async function _keepsUnconfirmedArchive(): Promise<void>
{
  const test = fixture();
  test.setPost(new Response('{"status":"appended","sequence":0}'));
  await test.archive.change();
  assert.strictEqual(test.archive.canCheck(), true);
  assert.strictEqual(test.archive.canRetry(), false);
  assert.strictEqual(test.archive.row()?.archived, false);
  const original = test.archive.commandId();
  assert.isOk(original);
  test.setStatus(new Response('{"status":"appended"}'));
  await test.archive.checkStatus();
  assert.strictEqual(test.archive.commandId(), original);
  assert.strictEqual(test.archive.canRetry(), false);
  assert.lengthOf(test.requests, 2);
  assert.strictEqual(test.requests[1]?.method, 'GET');
}

it('retains the original archive command after malformed success and status replies',
  _keepsUnconfirmedArchive);
