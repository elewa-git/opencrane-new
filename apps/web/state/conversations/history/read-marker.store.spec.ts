import { assert, it, vi } from 'vitest';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { deferredReply } from '../../../test/support/deferred-reply';
import { ReadMarkerStore } from './read-marker.store';
import {
  failedChatChangeResponse, readStateCommand, savedChatChangeResponse,
} from '../../../test/support/conversations/conversation-change';
import { appendedChatResponse } from '../../../test/support/conversations/workspace-message';

const wire = {
  group: 'group',
  posted: 'message.posted',
  appended: 'appended',
  advanced: 'conversation.read_advanced',
  get: 'GET',
  post: 'POST',
  read: 'read',
  emptyBody: '{}',
} as const;

const row = {
  conversationId: 'chat', mode: wire.group, participantIds: ['me', 'other'],
  createdBy: 'me', createdAt: '2026-10-14T00:00:00Z',
  joinEventId: 'join-one', archived: false, archivePosition: 0,
  throughPosition: 0,
} satisfies ChatConversation;

type MarkerRequest = { method: string; body?: string };

function requestMethod(request: MarkerRequest): string
{
  return request.method;
}

function readable()
{
  return true;
}

function chatId(): string
{
  return row.conversationId;
}

function readCurrentRow()
{
  return Promise.resolve(row);
}

function message(position: number, type: string = wire.posted): ChatRow
{
  return { id: `event-${position}`, position, type,
    time: '2026-10-14T00:00:00Z', data: { text: 'Hello' } };
}

function fixture()
{
  let selected = 'chat';
  function selectedChat()
  {
    return selected;
  }
  let postReply: Response | Error = appendedChatResponse(12);
  let statusReply = savedChatChangeResponse({ status: wire.appended, conversationId: 'chat',
    commandId: 'read-id', type: wire.advanced, sequence: 12,
    projection: { content: 'current', iam: 'current' } });
  const requests: MarkerRequest[] = [];
  function fetcher(_input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    requests.push({ method: init?.method ?? wire.get,
      ...(typeof init?.body === 'string' ? { body: init.body } : {}) });
    if (init?.method === wire.post) {
      if (postReply instanceof Error)
        return Promise.reject(postReply);
      return Promise.resolve(postReply);
    }
    return Promise.resolve(statusReply);
  }
  const reload = vi.fn(readCurrentRow);
  const accessChanged = vi.fn();
  const marker = new ReadMarkerStore(selectedChat, readable, reload, accessChanged,
    fetcher);
  marker.setRow(row);
  return { marker, requests, reload, accessChanged,
    select(value: string)
    {
      selected = value;
    },
    post(value: Response | Error)
    {
      postReply = value;
    },
    status(value: Response)
    {
      statusReply = value;
    },
  };
}

async function recordsNewestRow(): Promise<void>
{
  const test = fixture();
  await test.marker.rendered([message(1)], false, true, true);
  await test.marker.rendered([message(1), message(2)], false, true, true);
  await test.marker.rendered([message(1), message(2), message(3)], true, false, true);
  await test.marker.rendered([message(1), message(2), message(3)], true, true, false);
  assert.lengthOf(test.requests, 0);
  await test.marker.rendered([message(1), message(2), message(3)], true, true, true);
  assert.deepInclude(readStateCommand(test.requests[0]?.body ?? wire.emptyBody), {
    action: wire.read, joinEventId: 'join-one', throughPosition: 3, throughEventId: 'event-3',
  });
  assert.lengthOf(test.requests, 1);
  await test.marker.rendered([message(4, 'decision.recorded'), message(0)], true, true, true);
  assert.lengthOf(test.requests, 1);
}
it('marks only the newest rendered message after catch-up, visibility and scroll checks',
  recordsNewestRow);

async function keepsHighestPosition(): Promise<void>
{
  const test = fixture();
  test.marker.setRow({ ...row, throughPosition: 8 });
  await test.marker.rendered([message(7)], true, true, true);
  assert.lengthOf(test.requests, 0);
  await test.marker.rendered([message(9)], true, true, true);
  test.marker.setRow({ ...row, throughPosition: 2 });
  await test.marker.rendered([message(8)], true, true, true);
  assert.lengthOf(test.requests, 1);
  test.marker.setRow({ ...row, joinEventId: 'join-two', throughPosition: 0 });
  await test.marker.rendered([message(3)], true, true, true);
  assert.lengthOf(test.requests, 2);
}
it('keeps the highest saved or confirmed position for each join',
  keepsHighestPosition);

async function waitsForMembership(): Promise<void>
{
  const test = fixture();
  test.marker.setRow(undefined);
  await test.marker.rendered([message(3)], true, true, true);
  test.marker.setRow({ ...row, throughPosition: undefined });
  await test.marker.rendered([message(3)], true, true, true);
  assert.lengthOf(test.requests, 0);
}
it('waits for a server row with a saved position',
  waitsForMembership);

async function checksLostReply(): Promise<void>
{
  const test = fixture();
  test.post(failedChatChangeResponse(503));
  await test.marker.rendered([message(3)], true, true, true);
  const original = test.requests[0]?.body;
  test.status(failedChatChangeResponse(404));
  test.post(appendedChatResponse(3));
  await test.marker.rendered([message(4)], true, true, true);
  assert.deepEqual(test.requests.map(requestMethod), [wire.post, wire.get, wire.post, wire.post]);
  assert.strictEqual(test.requests[2]?.body, original);
  assert.notStrictEqual(test.requests[3]?.body, original);
}
it('keeps one command during an uncertain reply and checks status before another POST',
  checksLostReply);

async function discardsStaleResult(): Promise<void>
{
  const test = fixture();
  test.post(failedChatChangeResponse(409));
  await test.marker.rendered([message(3)], true, true, true);
  assert.lengthOf(test.reload.mock.calls, 1);
  test.select('other');
  test.marker.clear();
  await test.marker.rendered([message(4)], true, true, true);
  assert.lengthOf(test.requests, 1);
  test.select('chat');
  test.marker.setRow(row);
  test.post(failedChatChangeResponse(403));
  await test.marker.rendered([message(5)], true, true, true);
  assert.lengthOf(test.accessChanged.mock.calls, 1);
}
it('drops conflicts, clears on refusal and ignores a late reply after switching chats',
  discardsStaleResult);

async function sendsLaterPosition(): Promise<void>
{
  const held = deferredReply();
  const bodies: string[] = [];
  function fetcher(_input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    if (typeof init?.body === 'string')
      bodies.push(init.body);
    if (bodies.length === 1)
      return held.promise;
    return Promise.resolve(appendedChatResponse(4));
  }
  const marker = new ReadMarkerStore(chatId, readable, readCurrentRow,
    vi.fn(), fetcher);
  marker.setRow(row);
  const first = marker.rendered([message(3)], true, true, true);
  await marker.rendered([message(4)], true, true, true);
  assert.lengthOf(bodies, 1);
  held.release(appendedChatResponse(3));
  await first;
  assert.lengthOf(bodies, 2);
  assert.deepInclude(readStateCommand(bodies[1] ?? wire.emptyBody), { throughPosition: 4 });
}
it('sends one later command when a newer row appears during the first POST',
  sendsLaterPosition);

async function checksOriginalRequest(status: number): Promise<void>
{
  const test = fixture();
  if (status === 0)
    test.post(new TypeError('Network lost'));
  else
    test.post(failedChatChangeResponse(status));
  await test.marker.rendered([message(3)], true, true, true);
  const original = readStateCommand(test.requests[0]?.body ?? wire.emptyBody);
  test.status(savedChatChangeResponse({ status: wire.appended, conversationId: 'chat', commandId: original.id,
    type: wire.advanced, sequence: 3,
    projection: { content: 'current', iam: 'current' } }));
  await test.marker.rendered([message(3)], true, true, true);
  assert.deepEqual(test.requests.map(requestMethod), [wire.post, wire.get]);
}
it.each([0, 425, 503])('checks the original id after an uncertain %s',
  checksOriginalRequest);

async function abortsPreviousSelection(): Promise<void>
{
  let aborted = false;
  const held = deferredReply();
  function fetcher(_input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    function recordAbort()
    {
      aborted = true;
    }
    init?.signal?.addEventListener('abort', recordAbort);
    return held.promise;
  }
  let selected = 'chat';
  function selectedChat()
  {
    return selected;
  }
  const marker = new ReadMarkerStore(selectedChat, readable, readCurrentRow,
    vi.fn(), fetcher);
  marker.setRow(row);
  const first = marker.rendered([message(3)], true, true, true);
  selected = 'other';
  marker.clear();
  held.release(appendedChatResponse(3));
  await first;
  assert.strictEqual(aborted, true);
  marker.setRow({ ...row, conversationId: 'other' });
  await marker.rendered([message(2)], true, true, true);
  assert.isDefined(marker);
}
it('aborts an in-flight read when the selected chat changes',
  abortsPreviousSelection);

async function clearsOnRefusal(): Promise<void>
{
  const test = fixture();
  test.post(failedChatChangeResponse(425));
  await test.marker.rendered([message(3)], true, true, true);
  test.status(failedChatChangeResponse(403));
  await test.marker.rendered([message(4)], true, true, true);
  assert.deepEqual(test.requests.map(requestMethod), [wire.post, wire.get]);
  assert.lengthOf(test.accessChanged.mock.calls, 1);
}
it('clears after a refused change check without sending again',
  clearsOnRefusal);

async function discardsInvalidCommand(): Promise<void>
{
  const test = fixture();
  test.post(failedChatChangeResponse(400));
  await test.marker.rendered([message(3)], true, true, true);
  const firstBody = test.requests[0]?.body;
  await test.marker.rendered([message(4)], true, true, true);
  assert.deepEqual(test.requests.map(requestMethod), [wire.post, wire.post]);
  assert.notStrictEqual(test.requests[1]?.body, firstBody);
}
it('drops an invalid read id without checking its status',
  discardsInvalidCommand);

async function _checksUnconfirmedRead(): Promise<void>
{
  const test = fixture();
  test.post(new Response('{"status":"appended","sequence":0}'));
  await test.marker.rendered([message(3)], true, true, true);
  test.status(new Response('{"status":"appended"}'));
  await test.marker.rendered([message(3)], true, true, true);
  assert.lengthOf(test.requests, 2);
  assert.strictEqual(test.requests[0]?.method, wire.post);
  assert.strictEqual(test.requests[1]?.method, wire.get);
}

it('checks the original read marker when a success reply is unusable', _checksUnconfirmedRead);
