/** @file Stop desktop traffic whenever the viewer loses permission or the session expires. */
import { monotonicClock, type LeaseClock } from '@opencrane/computers-viewing/lease';
import { ViewStop } from '@opencrane/events-computers-viewing/views';
import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';
import { ViewLeaseStatus } from '@opencrane/protocol-computers-viewing/values';

/** Limit delivery to checking permission and sharing its remaining time with the viewer. */
interface DeliveryPermission
{
  /** Check immediately before forwarding bytes, even if the expiry timer is late. */
  allows(now?: number): boolean;
  /** Read the current deadline or a pause after access expires. */
  notice(): LeaseNotice;
}

interface ViewerSink {
  send(data: Buffer | string): void;
  readonly bufferedAmount: number;
}
interface DesktopSink {
  write(data: Buffer): boolean;
  readonly writableLength: number;
}
type DeliveryFault =
  | typeof ViewStop.Expired
  | typeof ViewStop.SlowViewer
  | typeof ViewStop.Protocol;
const OUTPUT_LIMIT = 4 * 1024 * 1024;
const SETUP_LIMIT = 2048;
const INPUT_LIMIT = 8192;

/** Reserve enough room for the socket to close even after accepting another frame. */
export function hasRoom(viewer: Pick<ViewerSink, 'bufferedAmount'>, frameBytes: number)
{
  // bufferedAmount includes socket and frame queues. Reserve the automatic close reply.
  return viewer.bufferedAmount + frameBytes + 127 <= OUTPUT_LIMIT;
}

/** Forward desktop messages only while the viewing lease and session are both current. */
export class ViewDelivery
{
  private viewer: ViewerSink | undefined;
  private desktop: DesktopSink | undefined;
  private stopped = false;
  private pausedNoticeSent = false;
  private heldForBrowser: Buffer[] = [];
  private heldForDesktop: Buffer[] = [];
  private browserBytes = 0;
  private desktopBytes = 0;

  private readonly lease: DeliveryPermission;
  private readonly expiresAt: number;
  private readonly stopSession: (reason: DeliveryFault) => void;
  private readonly clock: LeaseClock;

  /** Use the clock that supplied the expiry time so each send observes the same deadline. */
  constructor(
    lease: DeliveryPermission,
    expiresAt: number,
    stopSession: (reason: DeliveryFault) => void,
    clock: LeaseClock = monotonicClock,
  )
  {
    this.lease = lease;
    this.expiresAt = expiresAt;
    this.stopSession = stopSession;
    this.clock = clock;
  }

  /** Send the current permission notice as soon as both ends are available. */
  attach(viewer: ViewerSink, desktop: DesktopSink)
  {
    if (this.stopped)
      return;
    this.viewer = viewer;
    this.desktop = desktop;
    this.sendNotice();
  }

  /** Send a permitted picture or retain only the setup data needed after a pause. */
  toBrowser(message: Buffer, setup: boolean): boolean
  {
    if (!this.active() || !this.viewer)
      return false;
    const allowed = this.lease.allows(this.clock.now());
    // allows() can send the paused notice and stop delivery when the lease lapses.
    if (this.stopped)
      return false;
    if (!allowed) {
      this.sendNotice();
      if (setup && !this.stopped)
        this.holdForBrowser(message);
      return false;
    }
    if (!hasRoom(this.viewer, message.length + 14)) {
      this.fail(ViewStop.SlowViewer);
      return false;
    }
    this.viewer.send(message);
    return true;
  }

  /** Bound pending viewer replies while access is paused or the desktop is busy. */
  toDesktop(message: Buffer)
  {
    if (!this.active() || !this.desktop)
      return;
    const allowed = this.lease.allows(this.clock.now());
    // allows() can send the paused notice and stop delivery when the lease lapses.
    if (this.stopped)
      return;
    if (!allowed) {
      this.sendNotice();
      if (!this.stopped)
        this.holdForDesktop(message);
      return;
    }
    if (this.desktop.writableLength + message.length > OUTPUT_LIMIT) {
      this.fail(ViewStop.SlowViewer);
      return;
    }
    this.desktop.write(message);
  }

  /** Announce permission before replaying setup and any replies held during the pause. */
  leaseResumed()
  {
    this.sendNotice();
    if (this.stopped || !this.viewer)
      return;
    // The notice must precede setup; setup must precede the viewer's held replies.
    const browser = this.heldForBrowser;
    this.heldForBrowser = [];
    this.browserBytes = 0;
    for (const message of browser) this.toBrowser(message, true);
    const desktop = this.heldForDesktop;
    this.heldForDesktop = [];
    this.desktopBytes = 0;
    for (const message of desktop) this.toDesktop(message);
  }

  /** Let the viewer replace its deadline after a fresh access check. */
  leaseRenewed()
  {
    this.sendNotice();
  }

  /** Tell the browser to hide the desktop when its permission lapses. */
  leasePaused()
  {
    this.sendNotice();
  }

  /** Drop all queued traffic and prevent late permission checks from restarting delivery. */
  stop()
  {
    this.stopped = true;
    this.heldForBrowser = [];
    this.heldForDesktop = [];
    this.browserBytes = 0;
    this.desktopBytes = 0;
  }

  /** End the session on the first attempted send after expiry. */
  private active()
  {
    if (this.stopped)
      return false;
    if (this.clock.now() >= this.expiresAt) {
      this.fail(ViewStop.Expired);
      return false;
    }
    return true;
  }

  /** Send a pause only once, even if reading the notice triggers an expiry callback. */
  private sendNotice()
  {
    if (!this.active() || !this.viewer)
      return;
    const notice = this.lease.notice();
    // notice() can synchronously lapse the lease and re-enter this method.
    if (this.stopped)
      return;
    const paused = notice.lease === ViewLeaseStatus.Paused;
    if (paused && this.pausedNoticeSent)
      return;
    const text = JSON.stringify(notice);
    if (!hasRoom(this.viewer, Buffer.byteLength(text) + 14)) {
      this.fail(ViewStop.SlowViewer);
      return;
    }
    this.pausedNoticeSent = paused;
    this.viewer.send(text);
  }

  /** Keep only a bounded copy of setup data while the browser cannot receive it. */
  private holdForBrowser(message: Buffer)
  {
    // Only setup is retained. Bounds prevent a paused peer retaining unbounded memory.
    if (this.browserBytes + message.length > SETUP_LIMIT) {
      this.fail(ViewStop.Protocol);
      return;
    }
    this.heldForBrowser.push(Buffer.from(message));
    this.browserBytes += message.length;
  }

  /** Limit how many viewer replies may wait for permission to resume. */
  private holdForDesktop(message: Buffer)
  {
    if (this.desktopBytes + message.length > INPUT_LIMIT) {
      this.fail(ViewStop.SlowViewer);
      return;
    }
    this.heldForDesktop.push(Buffer.from(message));
    this.desktopBytes += message.length;
  }

  /** Discard pending data before asking the session owner to close the connection. */
  private fail(reason: DeliveryFault)
  {
    this.stop();
    this.stopSession(reason);
  }
}
