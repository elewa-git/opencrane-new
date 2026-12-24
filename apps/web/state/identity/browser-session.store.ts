/** @file Confirm a returning tab still has permission to receive private replies. */

import { Injectable, type OnDestroy } from '@angular/core';
import { sessionStatusSchema } from '@opencrane/protocol-identity-sessions';
import { Subject } from 'rxjs';

/** Ignore a focus event while the document is still hidden. */
const hiddenTab: DocumentVisibilityState = 'hidden';
/** Broadcast only this message when the person ends the browser session. */
const signedOutMessage = 'signed-out';
/** Keep private replies on hold for at most five seconds before closing the session. */
const sessionDeadlineMs = 5_000;

/** Notify open views and other tabs when the browser signs out. */
@Injectable({ providedIn: 'root' })
export class BrowserSessionStore implements OnDestroy
{
  private readonly ended = new Subject<void>();
  /** Tell subscribers to close private views and stop work for this session. */
  readonly signedOut = this.ended.asObservable();
  private readonly channel = typeof BroadcastChannel === 'undefined'
    ? undefined : new BroadcastChannel('opencrane-session');
  private readonly checkOnReturn = this.returned.bind(this);
  private readonly receiveSignOut = this.receive.bind(this);
  private stopped = false;
  private checking = false;
  private request: AbortController | undefined;

  /** Listen for sign-out and tab returns for the lifetime of the application. */
  constructor()
  {
    this.channel?.addEventListener('message', this.receiveSignOut);
    window.addEventListener('focus', this.checkOnReturn);
    window.addEventListener('pageshow', this.checkOnReturn);
    document.addEventListener('visibilitychange', this.checkOnReturn);
  }

  /** Tell open pages whether the browser has ended this session. */
  isActive(): boolean
  {
    return !this.stopped;
  }

  /** Hold private replies until a returning tab confirms its session. */
  acceptsPrivateFrames(): boolean
  {
    return !this.stopped && !this.checking;
  }

  /** Stop delivery in this tab before telling the other tabs to sign out. */
  signOut(): void
  {
    this.stop();
    this.channel?.postMessage(signedOutMessage);
  }

  /** End this session when another tab broadcasts its sign-out. */
  private receive(event: MessageEvent<string>): void
  {
    if (event.data === signedOutMessage)
      this.stop();
  }

  /** End private delivery once, even if a session check is still pending. */
  private stop(): void
  {
    if (this.stopped)
      return;
    this.stopped = true;
    this.request?.abort();
    this.ended.next();
  }

  /** Check access once when a hidden tab or page becomes visible again. */
  private returned(): void
  {
    if (document.visibilityState === hiddenTab || this.stopped || this.checking)
      return;
    // Block private delivery until the cookie has been checked again.
    this.checking = true;
    void this.checkSession();
  }

  /** Stop private delivery if the server cannot confirm sign-in within five seconds. */
  private async checkSession(): Promise<void>
  {
    const request = new AbortController();
    this.request = request;
    /** Abort the request if the server misses the deadline. */
    function expire(): void
    {
      request.abort();
    }
    const timeout = setTimeout(expire, sessionDeadlineMs);
    const options = { cache: 'no-store' as const, signal: request.signal };
    try {
      const response = await fetch('/auth/me', options);
      const session = sessionStatusSchema.safeParse(await response.json());
      const authenticated = response.ok && session.success && session.data.authenticated;
      if (!authenticated)
        this.stop();
    } catch {
      this.stop();
    } finally {
      clearTimeout(timeout);
      this.request = undefined;
      this.checking = false;
    }
  }

  /** Stop delivery and remove browser listeners as the application closes. */
  ngOnDestroy(): void
  {
    this.stop();
    this.ended.complete();
    this.channel?.close();
    window.removeEventListener('focus', this.checkOnReturn);
    window.removeEventListener('pageshow', this.checkOnReturn);
    document.removeEventListener('visibilitychange', this.checkOnReturn);
  }
}
