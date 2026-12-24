/** @file Issue short-lived view tickets and close open sessions when Server stops. */
import { randomBytes } from 'node:crypto';

import { ViewStop } from '@opencrane/events-computers/views';
import type { ViewStopReason } from '@opencrane/events-computers/views.types';

// Allow time to connect without keeping unused tickets indefinitely.
const TICKET_TTL_MS = 15_000;
// Require a new admission after two minutes, or sooner when the sign-in expires.
const VIEW_TTL_MS = 120_000;
const MAX_TICKETS = 1024;
const MAX_SESSIONS = 16;

/** Bind one socket upgrade to a member, browser session and conversation. */
export type ViewTicket = {
  /** Require the same browser session that requested this ticket. */
  cookie: string;
  /** Identify the member whose access Server checks again at upgrade. */
  memberId: string;
  /** Limit the viewer to the desktop associated with this chat. */
  conversationId: string;
  /** Link the start and end records for this view. */
  sessionId: string;
  /** Stop viewing by this time in Unix milliseconds even if access continues. */
  expires: number;
  /** Reject an unused ticket after this time in Unix milliseconds. */
  redeemBy: number;
};
type StopSession = (reason: ViewStopReason) => void;

/** Limit concurrent viewers and track shutdown work for this Server. */
export class ViewSessions {
  private opening = 0;
  private readonly tickets = new Map<string, ViewTicket>();
  private readonly stops = new Set<StopSession>();
  private readonly audits = new Set<Promise<void>>();

  /** Return a one-use key or refuse admission when tickets or viewer slots run out. */
  issueTicket(identity: Omit<ViewTicket, 'expires' | 'redeemBy'>, sessionExpiresAt: number) {
    for (const [key, ticket] of this.tickets) {
      if (ticket.redeemBy <= Date.now()) this.tickets.delete(key);
    }
    if (this.tickets.size >= MAX_TICKETS || !this.hasCapacity()) {
      throw new Error('View capacity');
    }
    const key = randomBytes(32).toString('hex');
    const ticket = {
      ...identity,
      expires: Math.min(sessionExpiresAt, Date.now() + VIEW_TTL_MS),
      redeemBy: Date.now() + TICKET_TTL_MS,
    };
    this.tickets.set(key, ticket);
    return key;
  }

  /** Consume the key before the caller checks expiry and the browser session. */
  takeTicket(key: string) {
    const ticket = this.tickets.get(key);
    // Consume even an invalid redemption so a failed attempt cannot reuse the ticket.
    this.tickets.delete(key);
    return ticket;
  }

  /** Reserve capacity during the upgrade or invoke the refusal handler. */
  async open(start: () => Promise<void>, refuse: () => Promise<void>) {
    if (!this.hasCapacity()) {
      await refuse();
      return;
    }
    this.opening++;
    try {
      await start();
    } finally {
      this.opening--;
    }
  }

  /** Register a shutdown callback and return the function that frees this slot. */
  ownSession(stop: StopSession) {
    this.stops.add(stop);
    const stops = this.stops;
    /** Release only this viewer even if both ends of the socket close. */
    function release() {
      // Deleting the same callback twice cannot release another viewer's place.
      stops.delete(stop);
    }
    return release;
  }

  /** Track the final audit append so shutdown can wait for it to settle. */
  async recordStop(append: () => Promise<void>) {
    const audit = append();
    this.audits.add(audit);
    try {
      await audit;
    } finally {
      this.audits.delete(audit);
    }
  }

  /** Stop all viewers, discard unused tickets and wait for outstanding audit writes. */
  async shutdown() {
    for (const stop of this.stops) {
      stop(ViewStop.Shutdown);
    }
    this.tickets.clear();
    await Promise.all(this.audits);
  }

  /** Count pending upgrades when deciding whether another viewer can start. */
  private hasCapacity() {
    return this.opening + this.stops.size < MAX_SESSIONS;
  }
}
