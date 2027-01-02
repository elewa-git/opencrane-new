/** @file Stop the current desktop feed when permission changes or its lease ends. */
import { ViewStop } from '@opencrane/events-computers-viewing/views';
import { ViewOutcome, ViewPhase, ViewStage } from '@opencrane/computers-viewing/timing';
import { ViewDelivery } from './view-delivery.ts';
import { monotonicClock, ViewLease } from '@opencrane/computers-viewing/lease';
import { relativeLeaseExpiry } from '@opencrane/computers-viewing/lease';
import type { viewTiming } from './view-timing.ts';
import type { ViewStopReason } from '@opencrane/events-computers-viewing/views.types';

type CheckPhase = typeof ViewPhase.AfterAudit | typeof ViewPhase.Renewal;
interface SessionSteps<Computer> {
  check(phase: CheckPhase, startedAt: number, validUntil: () => number | undefined): Promise<Computer>;
  openDesktop(): void;
  stop(reason: ViewStopReason): void;
}

/** Keep one desktop connection subject to renewed access and a fixed expiry. */
export class LiveViewSession<Computer>
{
  /** Track the last successful access check and when it expires. */
  readonly lease: ViewLease<Computer>;
  /** Allow pictures to pass only while the viewing lease is valid. */
  readonly delivery: ViewDelivery;
  private readonly startedAt = monotonicClock.now();
  private readonly timing: ReturnType<typeof viewTiming>;
  private readonly steps: SessionSteps<Computer>;
  private readonly expiryTimer: ReturnType<typeof setTimeout>;
  private firstCheck = true;
  private desktopOpening = false;
  private stopped = false;

  /** Arm the expiry timer immediately and leave the first check to the caller. */
  constructor(
    computer: Computer, expiresAt: number,
    timing: ReturnType<typeof viewTiming>, steps: SessionSteps<Computer>,
  )
  {
    this.timing = timing;
    this.steps = steps;
    const check = this.check.bind(this);
    const events = {
      resumed: this.resumed.bind(this), renewed: this.renewed.bind(this),
      paused: this.paused.bind(this), denied: this.denied.bind(this),
      unconfirmed: this.unconfirmed.bind(this),
    };
    this.lease = new ViewLease(check, computer, events);
    const stop = steps.stop.bind(steps);
    this.delivery = new ViewDelivery(this.lease, expiresAt, stop);
    const expired = this.expired.bind(this);
    const remainingMs = Math.max(0, expiresAt - monotonicClock.now());
    this.expiryTimer = setTimeout(expired, remainingMs);
  }

  /** Begin access checks after Server records the viewing attempt. */
  start()
  {
    // Start after the audit append; only a later access check may open the desktop.
    this.lease.start();
  }

  /** Let pending connection work detect when it must discard a late reply. */
  isStopped()
  {
    return this.stopped;
  }

  /** Stop delivery and timers once. Return false for a repeated stop. */
  stop(reason: ViewStopReason)
  {
    if (this.stopped)
      return false;
    this.stopped = true;
    const expiry = relativeLeaseExpiry(this.lease.validUntilAt(), this.startedAt);
    this.timing(ViewStage.Stop, reason, 0, expiry);
    this.lease.stop();
    this.delivery.stop();
    clearTimeout(this.expiryTimer);
    return true;
  }

  /** Distinguish the first check after audit from later lease renewals. */
  private check()
  {
    let phase: CheckPhase = ViewPhase.Renewal;
    if (this.firstCheck) {
      this.firstCheck = false;
      phase = ViewPhase.AfterAudit;
    }
    const validUntil = this.lease.validUntilAt.bind(this.lease);
    return this.steps.check(phase, this.startedAt, validUntil);
  }

  /** Open the desktop once and resume delivery when access returns. */
  private resumed()
  {
    this.timing(ViewStage.Resume, ViewOutcome.Succeeded);
    if (!this.desktopOpening) {
      this.desktopOpening = true;
      this.steps.openDesktop();
    }
    this.delivery.leaseResumed();
  }

  /** Tell delivery that the current permission now lasts longer. */
  private renewed()
  {
    this.delivery.leaseRenewed();
  }

  /** Suspend desktop traffic but keep the connection for a fresh check. */
  private paused()
  {
    this.timing(ViewStage.Pause, ViewStop.Unavailable);
    // Keep transports open to save a reconnect; ViewDelivery still refuses bytes.
    this.delivery.leasePaused();
  }

  /** End the view when a completed check shows that the viewer lost access. */
  private denied()
  {
    this.steps.stop(ViewStop.AccessChanged);
  }

  /** End the view when Server cannot confirm permission to continue. */
  private unconfirmed()
  {
    this.steps.stop(ViewStop.Unavailable);
  }

  /** Stop sending pictures when the session reaches its deadline. */
  private expired()
  {
    this.steps.stop(ViewStop.Expired);
  }
}
