import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
import { BrowserSessionStore } from './browser-session.store';

function restore() {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
afterEach(restore);

function checkReturningTab() {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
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
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]?.[0]).toBe('/auth/me');
    expect(request.mock.calls[0]?.[1]?.cache).toBe('no-store');
    expect(session.acceptsPrivateFrames()).toBe(false);
    reply.release(Response.json(body));
    function stopped() {
      expect(ended).toHaveBeenCalledOnce();
    }
    await vi.waitFor(stopped);
    expect(session.isActive()).toBe(false);
    expect(session.acceptsPrivateFrames()).toBe(false);
  } finally {
    session.ngOnDestroy();
  }
}

async function resumeDelivery() {
  const { session, ended, reply } = checkReturningTab();
  try {
    expect(session.acceptsPrivateFrames()).toBe(false);
    reply.release(Response.json({ authenticated: true, user: 'unused' }));
    function resumed() {
      expect(session.acceptsPrivateFrames()).toBe(true);
    }
    await vi.waitFor(resumed);
    expect(ended).not.toHaveBeenCalled();
  } finally {
    session.ngOnDestroy();
  }
}

async function signOutFirst() {
  const { session, request, ended, reply } = checkReturningTab();
  try {
    const signal = request.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    session.signOut();
    expect(signal?.aborted).toBe(true);
    reply.release(Response.json({ authenticated: true }));
    await reply.promise;
    expect(ended).toHaveBeenCalledOnce();
    expect(session.acceptsPrivateFrames()).toBe(false);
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
    expect(name).toBe('opencrane-session');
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
    channel.dispatchEvent(new MessageEvent('message', { data: { status: 'signed-out' } }));
    channel.dispatchEvent(new MessageEvent('message', { data: 'signed-in' }));
    expect(session.acceptsPrivateFrames()).toBe(true);
    expect(ended).not.toHaveBeenCalled();
    channel.dispatchEvent(new MessageEvent('message', { data: 'signed-out' }));
    channel.dispatchEvent(new MessageEvent('message', { data: 'signed-out' }));
    expect(session.acceptsPrivateFrames()).toBe(false);
    expect(ended).toHaveBeenCalledOnce();
  } finally {
    session.ngOnDestroy();
  }
  expect(TabChannel.tab.close).toHaveBeenCalledOnce();
}

it('ends delivery once and only on the sign-out broadcast', signOutFromAnotherTab);
