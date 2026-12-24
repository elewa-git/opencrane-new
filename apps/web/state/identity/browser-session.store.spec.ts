import { assert, afterEach, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
import { BrowserSessionStore } from './browser-session.store';

function restore()
{
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(restore);

function checkReturningTab()
{
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  visibility.mockReturnValue('visible');
  const reply = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(reply.promise);
  vi.stubGlobal('fetch', request);
  const session = new BrowserSessionStore();
  const ended = vi.fn();
  session.signedOut.subscribe(ended);
  window.dispatchEvent(new Event('focus'));
  window.dispatchEvent(new Event('pageshow'));
  return { session, request, ended, reply };
}

const unreadable = [{ authenticated: false }, { authenticated: 'true' }, {}, null];

/** Fail closed if a session is lost or the browser cannot confirm the response. */
async function unreadableSession(body: { authenticated?: boolean | string } | null)
{
  const { session, request, ended, reply } = checkReturningTab();
  try {
    assert.lengthOf(request.mock.calls, 1);
    assert.strictEqual(request.mock.calls[0]?.[0], '/auth/me');
    assert.strictEqual(request.mock.calls[0]?.[1]?.cache, 'no-store');
    assert.strictEqual(session.acceptsPrivateFrames(), false);
    reply.release(Response.json(body));
    function stopped()
    {
      assert.lengthOf(ended.mock.calls, 1);
    }
    await vi.waitFor(stopped);
    assert.strictEqual(session.isActive(), false);
    assert.strictEqual(session.acceptsPrivateFrames(), false);
  } finally {
    session.ngOnDestroy();
  }
}

async function resumeDelivery()
{
  const { session, ended, reply } = checkReturningTab();
  try {
    assert.strictEqual(session.acceptsPrivateFrames(), false);
    reply.release(Response.json({ authenticated: true, user: 'unused' }));
    function resumed()
    {
      assert.strictEqual(session.acceptsPrivateFrames(), true);
    }
    await vi.waitFor(resumed);
    assert.lengthOf(ended.mock.calls, 0);
  } finally {
    session.ngOnDestroy();
  }
}

async function signOutFirst()
{
  const { session, request, ended, reply } = checkReturningTab();
  try {
    const signal = request.mock.calls[0]?.[1]?.signal;
    assert.strictEqual(signal?.aborted, false);
    session.signOut();
    assert.strictEqual(signal?.aborted, true);
    reply.release(Response.json({ authenticated: true }));
    await reply.promise;
    assert.lengthOf(ended.mock.calls, 1);
    assert.strictEqual(session.acceptsPrivateFrames(), false);
  } finally {
    session.ngOnDestroy();
  }
}

it.each(unreadable)('ends delivery on a signed-out or invalid session %j', unreadableSession);
it('resumes private delivery only after a confirmed session', resumeDelivery);
it('never reopens a signed-out tab for a late successful check', signOutFirst);

/** Deliver test messages through the same event listener that other tabs use. */
class TabChannel extends EventTarget
{
  static tab: TabChannel;
  close = vi.fn();

  /** Retain the receiving end so each test can send a real message event. */
  constructor(name: string)
  {
    super();
    assert.strictEqual(name, 'opencrane-session');
    TabChannel.tab = this;
  }
}

/** Reject lookalike messages and stop private replies once on a real sign-out. */
function signOutFromAnotherTab()
{
  vi.stubGlobal('BroadcastChannel', TabChannel);
  const session = new BrowserSessionStore();
  const ended = vi.fn();
  session.signedOut.subscribe(ended);
  try {
    const channel = TabChannel.tab;
    const signOut = 'signed-out';
    channel.dispatchEvent(new MessageEvent('message', { data: { status: signOut } }));
    channel.dispatchEvent(new MessageEvent('message', { data: 'signed-in' }));
    assert.strictEqual(session.acceptsPrivateFrames(), true);
    assert.lengthOf(ended.mock.calls, 0);
    channel.dispatchEvent(new MessageEvent('message', { data: signOut }));
    channel.dispatchEvent(new MessageEvent('message', { data: signOut }));
    assert.strictEqual(session.acceptsPrivateFrames(), false);
    assert.lengthOf(ended.mock.calls, 1);
  } finally {
    session.ngOnDestroy();
  }
  assert.lengthOf(TabChannel.tab.close.mock.calls, 1);
}

it('ends delivery once and only on the sign-out broadcast', signOutFromAnotherTab);
