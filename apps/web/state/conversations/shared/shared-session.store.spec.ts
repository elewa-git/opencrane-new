import { afterEach, expect, it, vi } from 'vitest';

import { deferredReply } from '../../../test/support/deferred-reply';
import { SharedSessionStore } from './shared-session.store';
import { SessionStage, type PendingSession } from './shared-session.types';

const assistant = {
  assistantId: 'assistant',
  ownerId: 'group',
  kind: 'team',
  computerId: null,
  generation: 0,
  status: 'ready',
  changedAt: '2026-12-02T09:00:00Z',
  name: 'Team assistant',
  payingGroupId: 'group',
  canStartSession: true,
  busy: false,
};

function _restoreRequests(): void
{
  vi.unstubAllGlobals();
}

afterEach(_restoreRequests);

/** Load one eligible assistant through the same contract used by the screen. */
async function _chooseAssistant()
{
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(Response.json({ rows: [assistant] }));
  vi.stubGlobal('fetch', request);
  const controls = {
    focusHeading: vi.fn<() => void>(),
    focusPendingStatus: vi.fn<() => void>(),
    openSession: vi.fn<(conversationId: string) => void>(),
  };
  const store = new SharedSessionStore(controls);
  await store.load();
  const [choice] = store.eligible();
  if (!choice)
    throw new Error('Missing assistant choice');
  store.select(choice);
  return { store, controls, request };
}

/** A positive sequence alone does not prove that this particular session is ready. */
function _savedChange(session: PendingSession, commandId: string, iam: 'current' | 'applying')
{
  const projection = { content: 'current', iam };
  const change = {
    status: 'appended',
    conversationId: session.conversationId,
    commandId,
    type: 'conversation.created',
    sequence: 1,
    projection,
  };
  return Response.json(change);
}

/** Keep one command through a malformed receipt, a mismatched lookup and delayed access. */
async function _recoverSession(): Promise<void>
{
  const { store, controls, request } = await _chooseAssistant();
  request.mockResolvedValueOnce(Response.json({ status: 'appended', sequence: 0 }));
  await store.startSession();
  const original = store.pending();
  if (!original)
    throw new Error('Expected the original pending session');
  expect(original.stage).toBe(SessionStage.Unconfirmed);
  expect(request).toHaveBeenCalledTimes(2);
  request.mockResolvedValueOnce(_savedChange(original, 'other', 'current'));
  await store.checkStatus();
  expect(store.pending()?.stage).toBe(SessionStage.Unconfirmed);
  expect(controls.openSession).not.toHaveBeenCalled();

  request.mockResolvedValueOnce(_savedChange(original, original.commandId, 'applying'));
  await store.checkStatus();
  expect(store.pending()?.stage).toBe(SessionStage.Applying);
  expect(controls.openSession).not.toHaveBeenCalled();

  request.mockResolvedValueOnce(_savedChange(original, original.commandId, 'current'));
  await store.checkStatus();
  expect(controls.openSession).toHaveBeenCalledExactlyOnceWith(original.conversationId);
  expect(store.pending()).toBeUndefined();
  for (const call of request.mock.calls.slice(2))
    expect(call[1]?.method).toBeUndefined();
}

/** Recover a missing status with the exact original command, only on an explicit retry. */
async function _retrySession(): Promise<void>
{
  const { store, request } = await _chooseAssistant();
  request.mockRejectedValueOnce(new TypeError('Lost reply'));
  await store.startSession();
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await store.checkStatus();
  const previous = store.pending();
  expect(previous?.stage).toBe(SessionStage.Unconfirmed);
  expect(request).toHaveBeenCalledTimes(3);

  request.mockResolvedValueOnce(Response.json({ status: 'appended', sequence: 1 }));
  request.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await store.resendPending();
  expect(request.mock.calls[3]?.[1]?.body).toBe(request.mock.calls[1]?.[1]?.body);
  expect(store.pending()?.stage).toBe(SessionStage.Recorded);
  await store.resendPending();
  expect(request).toHaveBeenCalledTimes(5);
}

/** A sign-in refusal clears the selection and every private name on the screen. */
async function _loseAccess(): Promise<void>
{
  const { store, request, controls } = await _chooseAssistant();
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await store.startSession();
  expect(store.accessChanged()).toBe(true);
  expect(store.selection()).toBeUndefined();
  expect(store.pending()).toBeUndefined();
  expect(store.eligible()).toEqual([]);
  expect(controls.focusHeading).toHaveBeenCalledOnce();
}

/** A status read that finishes after the member left cannot open a private conversation. */
async function _leaveDuringLookup(): Promise<void>
{
  const { store, request, controls } = await _chooseAssistant();
  request.mockRejectedValueOnce(new TypeError('Lost reply'));
  await store.startSession();
  const original = store.pending();
  if (!original)
    throw new Error('Missing session');
  const reply = deferredReply();
  request.mockReturnValueOnce(reply.promise);
  const checking = store.checkStatus();
  store.close();
  expect(request.mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
  reply.release(_savedChange(original, original.commandId, 'current'));
  await checking;
  expect(controls.openSession).not.toHaveBeenCalled();
}

it('checks the original command and both projections before opening', _recoverSession);
it('reuses the command only after a person retries an unconfirmed send', _retrySession);
it('discards private details after a sign-in refusal', _loseAccess);
it('ignores a status reply after the screen closes', _leaveDuringLookup);
