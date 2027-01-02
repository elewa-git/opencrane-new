import { afterEach, expect, it, vi } from 'vitest';

import { ReadFailure, savedChatChange, sendChatMessage } from './chat-session-http';

const command = { conversationId: 'conversation', id: 'message', text: 'Hello' };

function _restoreFetch(): void
{
  vi.unstubAllGlobals();
}

afterEach(_restoreFetch);

/** An HTTP success cannot confirm a send unless it contains the saved receipt. */
async function _recoverInvalidReceipt(): Promise<void>
{
  const post = Response.json({ status: 'unexpected' });
  const saved = Response.json({ status: 'appended', commandId: command.id });
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValueOnce(post);
  request.mockResolvedValueOnce(saved);
  vi.stubGlobal('fetch', request);

  await sendChatMessage(command);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[0]).toBe('/api/conversations/conversation/changes/message');
  expect(request.mock.calls[1]?.[1]?.method).toBeUndefined();
}

/** Check the command id before clearing an unconfirmed message. */
async function _rejectOtherChange(): Promise<void>
{
  const response = Response.json({ status: 'appended', commandId: 'different' });
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValue(response);
  vi.stubGlobal('fetch', request);
  await expect(savedChatChange(command)).resolves.toBe(false);
}

/** A denial rules out the write, so never look up the original command afterwards. */
async function _denyWithoutLookup(): Promise<void>
{
  const denied = new Response(null, { status: 403 });
  const request = vi.fn<typeof fetch>();
  request.mockResolvedValue(denied);
  vi.stubGlobal('fetch', request);
  await expect(sendChatMessage(command)).rejects.toBeInstanceOf(ReadFailure);
  expect(request).toHaveBeenCalledTimes(1);
}

it('checks the original change after an invalid send receipt', _recoverInvalidReceipt);
it('rejects another command’s receipt', _rejectOtherChange);
it('stops immediately when access is refused', _denyWithoutLookup);

/** Keep a rejected browser request for diagnostics, even without an Error stack. */
async function _retainBrowserRejection(): Promise<void>
{
  const rejection = { status: 503 };
  const request = vi.fn<typeof fetch>();
  request.mockRejectedValueOnce(rejection);
  const unrelated = { status: 'appended', commandId: 'different' };
  request.mockResolvedValueOnce(Response.json(unrelated));
  vi.stubGlobal('fetch', request);

  const expected = new Error('Chat request failed', { cause: rejection });
  await expect(sendChatMessage(command)).rejects.toMatchObject({ cause: expected });
}

it('keeps the browser failure when a send cannot be confirmed', _retainBrowserRejection);
