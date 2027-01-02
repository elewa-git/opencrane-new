/** @file Coordinate the desktop connection and the deadline for hiding a picture in Web. */
import { signal, type Signal } from '@angular/core';
import type { RFB } from '@novnc/novnc/lib/rfb.js';
import { liveViewAdmissionSchema } from '@opencrane/protocol-computers-viewing';
import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';
import {
  viewRequestHeader, viewRequestMarker, ViewCloseCode, ViewLeaseStatus,
} from '@opencrane/protocol-computers-viewing/values';
import { LeaseChannel } from './lease-channel';
import { ViewerState, type ViewerConstructor, type ViewerLoader } from './live-view.types';

/** Distinguish a change in access from a temporary connection failure. */
function stateForCloseCode(code: number): ViewerState
{
  if (code === ViewCloseCode.AccessChanged)
    return ViewerState.AccessChanged;
  if (code === ViewCloseCode.AccessCheckFailed)
    return ViewerState.Failed;
  return ViewerState.Disconnected;
}

/** Keep admission, the desktop and its permission timer together for a single dialog. */
export class LiveViewStore
{
  private readonly stateValue = signal<ViewerState>(ViewerState.Disconnected);
  private readonly fitValue = signal(true);
  private readonly viewOpenValue = signal(false);
  private readonly viewedAtValue = signal<string | undefined>(undefined);
  private readonly accessConfirmedValue = signal(false);

  /** Tell the dialog whether it can show a picture or needs to explain a pause. */
  readonly state = this.stateValue.asReadonly();
  /** Scale the desktop to fit the dialog when the member chooses that view. */
  readonly fit = this.fitValue.asReadonly();
  /** Keep the viewing session alive only while its dialog is open. */
  readonly viewOpen = this.viewOpenValue.asReadonly();
  /** Report when the current picture became visible, if viewing has started. */
  readonly viewedAt = this.viewedAtValue.asReadonly();
  /** Allow the dialog to show the desktop only while its permission is current. */
  readonly accessConfirmed = this.accessConfirmedValue.asReadonly();

  private viewer: RFB | undefined;
  private socket: WebSocket | undefined;
  private attempt = 0;
  private channel: LeaseChannel | undefined;
  private viewerConstructor: ViewerConstructor | undefined;
  private viewerToken = 0;
  private connected = false;
  private viewerConnected = false;
  private serverPaused = true;
  private locallyExpired = true;
  private leaseTimer: ReturnType<typeof setTimeout> | undefined;
  private leaseDeadline = -Infinity;

  private readonly conversationId: Signal<string>;
  private readonly display: () => HTMLElement;
  private readonly loadViewer: ViewerLoader;

  /** Resolve the display element only once Angular has created the dialog. */
  constructor(conversationId: Signal<string>, display: () => HTMLElement, loadViewer: ViewerLoader)
  {
    this.conversationId = conversationId;
    this.display = display;
    this.loadViewer = loadViewer;
  }

  /** Request access only when the person opens the viewer. */
  watch(): void
  {
    this.viewOpenValue.set(true);
    void this.open();
  }

  /** Release the connection when the viewing window closes. */
  panelClosed(): void
  {
    this.viewOpenValue.set(false);
    this.close(ViewerState.Disconnected);
  }

  /** Ask for a fresh ticket after a failed connection. */
  retry(): void
  {
    void this.open();
  }

  /** Keep the chosen scale when a paused viewer starts again. */
  zoom(fit: boolean): void
  {
    this.fitValue.set(fit);
    if (this.viewer)
      this.viewer.scaleViewport = fit;
  }

  /** Invalidate pending replies before releasing the socket and clearing the picture. */
  private close(state: ViewerState): void
  {
    this.attempt++;
    clearTimeout(this.leaseTimer);
    this.clearPicture();
    this.socket?.close();
    this.socket = undefined;
    this.channel = undefined;
    this.connected = false;
    this.accessConfirmedValue.set(false);
    this.serverPaused = true;
    this.locallyExpired = true;
    this.stateValue.set(state);
    this.viewedAtValue.set(undefined);
  }

  /** Remove private pixels and ignore any disconnect from the old viewer. */
  private clearPicture()
  {
    // Ignore the old viewer's disconnect so it cannot close the new viewer or session.
    this.viewerToken++;
    const viewer = this.viewer;
    this.viewer = undefined;
    this.viewerConnected = false;
    viewer?.disconnect();
    this.channel?.detachViewer();
    this.display().replaceChildren();
  }

  /** Require both the ticket and session id before loading any desktop code. */
  private async open(): Promise<void>
  {
    const attempt = ++this.attempt;
    this.stateValue.set(ViewerState.Connecting);
    try
    {
      const conversation = encodeURIComponent(this.conversationId());
      const url = `/api/conversations/${conversation}/view`;
      const headers = { [viewRequestHeader]: viewRequestMarker };
      const request = { method: 'POST', headers };
      const response = await fetch(url, request);
      if (attempt !== this.attempt)
        return;
      if (response.status === 401 || response.status === 403)
        return this.close(ViewerState.Unavailable);
      if (response.status === 503)
        return this.close(ViewerState.Failed);
      if (!response.ok)
        return this.close(ViewerState.Disconnected);

      const admission = liveViewAdmissionSchema.parse(await response.json());
      if (attempt !== this.attempt)
        return;
      const viewer = await this.loadViewer();
      if (attempt !== this.attempt)
        return;
      this.viewerConstructor = viewer;
      this.connectViewer(admission.ticket, attempt);
    }
    catch (failure)
    {
      if (attempt !== this.attempt)
        return;
      // A parsing error can contain the viewing ticket. Keep only its category.
      const cause = failure instanceof Error ? failure.name : typeof failure;
      console.warn('Could not open the computer view', { cause });
      this.close(ViewerState.Disconnected);
    }
  }

  /** Attach the permission channel before the desktop receives any images. */
  private connectViewer(ticket: string, attempt: number)
  {
    const path = `/ws/conversations/${encodeURIComponent(this.conversationId())}/view`;
    const address = new URL(path, location.href);
    address.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const protocols = ['binary', ticket];
    const socket = new WebSocket(address, protocols);
    this.socket = socket;
    const onSocketClose = this.socketClosed.bind(this, attempt);
    socket.addEventListener('close', onSocketClose);
    /** Pass permission changes only to the current viewing attempt. */
    function notice(this: LiveViewStore, lease: LeaseNotice)
    {
      if (attempt === this.attempt)
        this.onLeaseNotice(attempt, lease);
    }
    /** Close the current view if the server message is malformed. */
    function invalid(this: LiveViewStore)
    {
      if (attempt === this.attempt)
        this.close(ViewerState.Disconnected);
    }
    const onNotice = notice.bind(this);
    const onInvalid = invalid.bind(this);
    const events = { notice: onNotice, invalid: onInvalid };
    this.channel = new LeaseChannel(socket, events);
    this.startViewer(attempt);
  }

  /** Use a read-only viewer and ignore changes from a replaced instance. */
  private startViewer(attempt: number)
  {
    const channel = this.channel;
    const Rfb = this.viewerConstructor;
    if (!channel || !Rfb || attempt !== this.attempt)
      return;
    const token = ++this.viewerToken;
    const port = channel.attachViewer();
    const viewer = new Rfb(this.display(), port);
    this.viewer = viewer;
    this.viewerConnected = false;
    viewer.viewOnly = true;
    viewer.scaleViewport = this.fit();
    viewer.resizeSession = false;
    viewer.focusOnClick = false;
    /** Keep a late connection from restoring an old picture. */
    function connected(this: LiveViewStore)
    {
      if (attempt !== this.attempt || token !== this.viewerToken)
        return;
      this.connected = true;
      this.viewerConnected = true;
      this.updateViewState();
    }
    /** Prevent an old display from ending a newer session. */
    function disconnected(this: LiveViewStore)
    {
      if (attempt === this.attempt && token === this.viewerToken)
        this.close(ViewerState.Disconnected);
    }
    const onConnected = connected.bind(this);
    const onDisconnected = disconnected.bind(this);
    viewer.addEventListener('connect', onConnected);
    viewer.addEventListener('disconnect', onDisconnected);
    if (channel.handshakeComplete)
      channel.replayHandshake();
  }

  /** Hide the desktop whenever Server cannot confirm continued access. */
  private onLeaseNotice(attempt: number, notice: LeaseNotice)
  {
    const channel = this.channel;
    if (!channel)
      return;
    if (notice.lease === ViewLeaseStatus.Valid) {
      this.serverPaused = false;
      this.accessConfirmedValue.set(true);
      this.armLeaseDeadline(channel.localDeadline(notice));
      if (!this.viewer && channel.handshakeComplete)
        this.startViewer(attempt);
    } else {
      this.serverPaused = true;
      this.accessConfirmedValue.set(false);
      if (channel.handshakeComplete)
        this.clearPicture();
    }
    this.updateViewState();
  }

  /** Stop displaying the picture on time even if the next notice is lost. */
  private armLeaseDeadline(deadline: number)
  {
    clearTimeout(this.leaseTimer);
    this.leaseDeadline = deadline;
    this.locallyExpired = performance.now() >= deadline;
    const expire = this.expireLease.bind(this);
    const remainingMs = Math.max(0, deadline - performance.now());
    this.leaseTimer = setTimeout(expire, remainingMs);
  }

  /** Clear an expired image without waiting for a socket close. */
  private expireLease()
  {
    this.locallyExpired = true;
    this.updateViewState();
  }

  /** Show a picture only while both the connection and access are current. */
  private updateViewState()
  {
    // Check the clock again before showing pixels because a browser timer may have stalled.
    this.locallyExpired ||= performance.now() >= this.leaseDeadline;
    if (!this.connected) {
      this.stateValue.set(ViewerState.Connecting);
    } else if (this.serverPaused || this.locallyExpired || !this.viewerConnected) {
      this.stateValue.set(ViewerState.Paused);
    } else {
      if (this.state() !== ViewerState.Viewing) {
        this.viewedAtValue.set(new Date().toISOString());
      }
      this.stateValue.set(ViewerState.Viewing);
    }
  }

  /** Ignore the close event from an earlier viewing attempt. */
  private socketClosed(attempt: number, event: CloseEvent): void
  {
    if (attempt !== this.attempt)
      return;
    const state = stateForCloseCode(event.code);
    this.close(state);
  }
}
