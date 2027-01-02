/** @file Keep desktop access current by checking the same computer throughout a viewing session. */
import { ViewStop } from '@opencrane/events-computers-viewing/views';
import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';
import { viewLeaseMs, ViewLeaseStatus } from '@opencrane/protocol-computers-viewing/values';
import { ViewCheckUnavailable, viewCheckMs } from './view-access.ts';

import { ViewOutcome, type ViewPhase } from './view-timing.ts';

type LeasePhase = typeof ViewPhase[keyof typeof ViewPhase];

// Count permission from the check's start, keeping delivery below the two-second revocation bound.
// Check every 250 ms so overlapping replies can renew it before the 1,500 ms lease ends.
// Give each check at most viewCheckMs (1,200 ms); a late answer earns no lease time.
const CHECK_EVERY_MS = 250;
// Bound unfinished work when checks take longer than the interval.
const MAX_CHECKS_IN_FLIGHT = 5;
const RESUME_MARGIN_MS = 500;
const NO_LEASE_LIMIT_MS = 10_000;
const ADMISSION_RETRY_LIMIT_MS = 5000;

/** Measure deadlines on one elapsed-time clock shared with the sender. */
export interface LeaseClock {
  /** Return elapsed milliseconds using the same origin for the whole session. */
  now(): number;
}
/** Measure elapsed time independently of changes to the wall clock. */
function now() {
  // Wall-clock corrections must never lengthen permission to deliver desktop bytes.
  return performance.now();
}
/** Use the process clock so changes to wall time cannot extend permission. */
export const monotonicClock: LeaseClock = { now };

/** Bound each permission check so a slow answer cannot keep a desktop visible. */
export function deadline<T>(work: Promise<T>): Promise<T> {
  /** Stop the timer as soon as the permission check settles. */
  function wait(resolve: (result: T) => void, reject: (error: Error) => void) {
    /** Treat a missed deadline as an unavailable answer. */
    function timedOut() {
      reject(new ViewCheckUnavailable('deadline'));
    }
    const timer = setTimeout(timedOut, viewCheckMs);
    /** Cancel the timer when the answer has arrived. */
    function clearDeadline() {
      clearTimeout(timer);
    }
    const settled = work.then(resolve, reject);
    void settled.finally(clearDeadline);
  }
  return new Promise(wait);
}

/** Report that no access check completed within the admission window. */
export class ViewAccessUnconfirmed extends Error {}

/** Leave time for an unavailable permission service to recover. */
function waitForRetry() {
  /** Space out attempts to confirm access during admission. */
  function wait(resolve: () => void) {
    setTimeout(resolve, CHECK_EVERY_MS);
  }
  return new Promise<void>(wait);
}

/** Retry unavailable answers within the admission limit and propagate refusals immediately. */
export async function confirmAccess<T>(check: () => Promise<T>, clock = monotonicClock) {
  const firstStartedAt = clock.now();
  while (clock.now() - firstStartedAt < ADMISSION_RETRY_LIMIT_MS) {
    try {
      return await deadline(check());
    } catch (error) {
      if (!(error instanceof ViewCheckUnavailable)) throw error;
      const nextAttemptAge = clock.now() - firstStartedAt + CHECK_EVERY_MS;
      if (nextAttemptAge >= ADMISSION_RETRY_LIMIT_MS) break;
      await waitForRetry();
    }
  }
  throw new ViewAccessUnconfirmed('Access checks did not answer in time');
}

interface LeaseEvents {
  resumed(): void;
  renewed(): void;
  paused(): void;
  denied(): void;
  unconfirmed(): void;
}

/** Keep local start and stop decisions separate from the two states sent to Web. */
const LeaseState = {
  /** Wait for the first access check before showing any picture. */
  Proving: 'proving',
  ...ViewLeaseStatus,
  /** Ignore further replies once the viewing session has closed. */
  Stopped: 'stopped',
} as const;

/** Represent every local stage while retaining the wire values for permission changes. */
type LeaseState = typeof LeaseState[keyof typeof LeaseState];

/** Check access repeatedly and stop a late reply from extending expired permission. */
export class ViewLease<Computer> {
  private state: LeaseState = LeaseState.Proving;
  private validUntil = -Infinity;
  private outsideSince = 0;
  private origin = 0;
  private inFlight = 0;
  private interval: ReturnType<typeof setInterval> | undefined;
  private lapseTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly check: () => Promise<Computer>;
  private readonly expected: Computer;
  private readonly events: LeaseEvents;
  private readonly clock: LeaseClock;

  /** Bind the checks and notifications to the computer selected at admission. */
  constructor(
    check: () => Promise<Computer>, expected: Computer, events: LeaseEvents,
    clock = monotonicClock,
  ) {
    this.check = check;
    this.expected = expected;
    this.events = events;
    this.clock = clock;
  }

  /** Start checking immediately and schedule overlapping checks only while active. */
  start() {
    if (this.state === LeaseState.Stopped || this.interval !== undefined)
      return;
    this.origin = this.clock.now();
    this.outsideSince = this.origin;
    void this.watchAuthority();
    if (this.isStopped()) return;
    const tick = this.tick.bind(this);
    this.interval = setInterval(tick, CHECK_EVERY_MS);
  }

  /** Check expiry before sending bytes even when a timer has been delayed. */
  allows(now = this.clock.now()): boolean {
    if (this.state === LeaseState.Valid && now >= this.validUntil)
      this.lapse();
    return this.state === LeaseState.Valid;
  }

  /** Expose the local expiry time only while permission has a deadline. */
  validUntilAt(): number | undefined {
    if (this.validUntil === -Infinity) return undefined;
    return this.validUntil;
  }

  /** Express the remaining lease relative to this session for the viewer. */
  notice(): LeaseNotice {
    const now = this.clock.now();
    if (!this.allows(now))
      return { lease: ViewLeaseStatus.Paused };
    const at = Math.floor(now - this.origin);
    const until = Math.floor(this.validUntil - this.origin);
    if (until - at < 1)
      return { lease: ViewLeaseStatus.Paused };
    return { lease: ViewLeaseStatus.Valid, at, until };
  }

  /** Prevent late checks or timers from reopening the session. */
  stop() {
    this.state = LeaseState.Stopped;
    clearInterval(this.interval);
    clearTimeout(this.lapseTimer);
  }

  /** Limit outstanding checks and end a long period without confirmation. */
  private tick() {
    if (this.state === LeaseState.Stopped)
      return;
    const now = this.clock.now();
    this.allows(now);
    if (this.isStopped()) return;
    if (this.state !== LeaseState.Valid && now - this.outsideSince >= NO_LEASE_LIMIT_MS) {
      this.stop();
      this.events.unconfirmed();
      return;
    }
    if (this.inFlight < MAX_CHECKS_IN_FLIGHT) void this.watchAuthority();
  }

  /** Measure permission from the start of the check, including time spent waiting. */
  private async watchAuthority() {
    const startedAt = this.clock.now();
    this.inFlight++;
    try {
      const computer = await deadline(this.check());
      this.acceptSuccess(startedAt, computer);
    } catch (error) {
      this.acceptFailure(error instanceof ViewCheckUnavailable);
    } finally {
      this.inFlight--;
    }
  }

  /** Reject a changed computer and prevent old replies from extending permission. */
  private acceptSuccess(startedAt: number, computer: Computer) {
    if (this.state === LeaseState.Stopped)
      return;
    if (JSON.stringify(computer) !== JSON.stringify(this.expected)) {
      this.deny();
      return;
    }
    const now = this.clock.now();
    // Expired lapse and deadline timers normally run before a waiting denial or stale success
    // is read. A success can still be processed late inside the same task, and it earns nothing.
    if (now - startedAt > viewCheckMs) return;
    this.allows(now);
    if (this.isStopped()) return;
    this.validUntil = Math.max(this.validUntil, startedAt + viewLeaseMs);
    if (this.state === LeaseState.Valid) {
      this.armLapseTimer();
      this.events.renewed();
    } else if (this.validUntil - now >= RESUME_MARGIN_MS) {
      this.state = LeaseState.Valid;
      this.armLapseTimer();
      this.events.resumed();
    }
  }

  /** End viewing on refusal and let an unavailable answer expire naturally. */
  private acceptFailure(unavailable: boolean)
  {
    if (this.state === LeaseState.Stopped || unavailable)
      return;
    this.deny();
  }

  /** Check for a stop triggered by a notification during this operation. */
  private isStopped() {
    return this.state === LeaseState.Stopped;
  }

  /** Replace the previous timer with one for the latest confirmed expiry. */
  private armLapseTimer() {
    clearTimeout(this.lapseTimer);
    const lapse = this.checkLapse.bind(this);
    this.lapseTimer = setTimeout(lapse, this.validUntil - this.clock.now());
  }

  /** Schedule another check if the timer ran before the exact expiry. */
  private checkLapse() {
    // Send-time checks also enforce this boundary when the timer cannot run promptly.
    this.allows();
    if (this.state === LeaseState.Valid)
      this.armLapseTimer();
  }

  /** Pause delivery until a fresh check leaves time to resume safely. */
  private lapse() {
    this.state = LeaseState.Paused;
    this.outsideSince = this.validUntil;
    clearTimeout(this.lapseTimer);
    this.events.paused();
  }

  /** Stop all checks before telling the caller that permission was lost. */
  private deny() {
    this.stop();
    this.events.denied();
  }
}

/** Report expiry as time since the session began when both times are known. */
export function relativeLeaseExpiry(
  validUntilAt: number | undefined,
  sessionStartedAt: number | undefined,
) {
  if (validUntilAt === undefined || sessionStartedAt === undefined) return {};
  return { validUntil: validUntilAt - sessionStartedAt };
}

/** Distinguish a temporary outage from a refused request to view the desktop. */
export function checkOutcome(error: Error | undefined)
{
  if (error instanceof ViewCheckUnavailable)
    return ViewStop.Unavailable;
  return ViewOutcome.Denied;
}

/** Report which check was unavailable without disclosing the underlying error. */
export function checkFailureDetails(
  phase: LeasePhase,
  checkedAtMonotonic: number,
  validUntilAt: number | undefined,
  sessionStartedAt: number | undefined,
  error: Error | undefined,
) {
  const failure = leaseCheckDetails(
    phase, checkedAtMonotonic, validUntilAt, sessionStartedAt,
  );
  if (error instanceof ViewCheckUnavailable) return { ...failure, boundary: error.boundary };
  return failure;
}

/** Keep the phase, check time and expiry together for a single access check. */
export function leaseCheckDetails(
  phase: LeasePhase,
  checkedAtMonotonic: number,
  validUntilAt: number | undefined,
  sessionStartedAt: number | undefined,
) {
  return {
    phase,
    checkedAtMonotonic,
    ...relativeLeaseExpiry(validUntilAt, sessionStartedAt),
  };
}
