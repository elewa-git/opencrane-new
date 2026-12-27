/** @file Send ordered directory changes while the member retains current admin access. */
import { setImmediate as yieldIo } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import type { WebSocket } from 'ws';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { MemberRole } from '@opencrane/events-people-membership';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { RealtimeMessage } from '@opencrane/protocol-people-updates/types';
import { MemberFeed } from '@opencrane/protocol-people-updates/values';

import type { RealtimeOptions } from './realtime.types.ts';
import {
  maximumQueuedBytes, membersUnavailable, millisecondsPerSecond, SocketClose,
} from './socket-limits.ts';

const accessCheckMs = 1_500;
const accessPollMs = 250;
// Match the maximum number of rows returned by the PostgreSQL member feed.
const memberPageRows = 100;
const DirectoryLog = {
  Backpressure: 'members.backpressure',
  Read: 'members.read',
} as const;

/** Keep the authorised position, access deadline and pending work local to one socket. */
class DirectorySubscription
{
  private readonly socket: WebSocket;
  private readonly session: SessionData;
  private readonly config: AuthConfig;
  private readonly logger: FastifyBaseLogger;
  private readonly options: RealtimeOptions | undefined;
  private position = 0;
  private generation = 0;
  private active = false;
  private running = false;
  private dirty = false;
  private subscribed = false;
  private ready = false;
  private memberId: string | undefined;
  private checking = false;
  private leaseUntil = 0;

  /** Listen before the first read so a change during catch-up still wakes the subscription. */
  constructor(
    socket: WebSocket,
    session: SessionData,
    config: AuthConfig,
    logger: FastifyBaseLogger,
    options?: RealtimeOptions,
  )
  {
    this.socket = socket;
    this.session = session;
    this.config = config;
    this.logger = logger;
    this.options = options;
    const wake = this.wake.bind(this);
    const unlisten = options?.feed.listen(wake);
    const poll = this.poll.bind(this);
    const permissions = setInterval(poll, accessPollMs);
    permissions.unref();

    /** Release the database listener and stop polling as soon as the socket closes. */
    const release = () =>
    {
      this.active = false;
      unlisten?.();
      clearInterval(permissions);
    };
    socket.once('close', release);
  }

  /** Send one reply checked against the directory message contract. */
  private send(message: RealtimeMessage)
  {
    this.socket.send(JSON.stringify(message));
  }

  /** Capture the current position and generation for the next directory reply. */
  private envelope()
  {
    const position = this.position;
    const generation = this.generation;
    return { version: MemberFeed.Version, topic: MemberFeed.Topic, position, generation };
  }

  /** Stop delivery when a permission check fails to return a decision in time. */
  private unavailable()
  {
    this.active = false;
    this.socket.close(SocketClose.RetryLater, 'members access unavailable');
  }

  /** Confirm the current role and permission before another batch can leave. */
  private async allowed()
  {
    const { socket, options, config, session } = this;
    if (!options?.store || !isOrganisationSession(config, session)
      || session.exp * millisecondsPerSecond <= Date.now())
      return false;
    const deadline = performance.now() + accessCheckMs;
    const expire = this.unavailable.bind(this);
    const watchdog = setTimeout(expire, accessCheckMs);
    try {
      this.memberId ??= await options.feed.memberId(
        options.binding.silo, config.issuerUrl, session.sub,
      );
      if (!this.memberId)
        return false;
      await readActiveMember(options.store, options.binding, this.memberId, MemberRole.Admin);
      if (performance.now() >= deadline || socket.readyState !== socket.OPEN)
        return false;
      this.leaseUntil = deadline;
      return true;
    } catch (error) {
      if (error instanceof MemberAccessRefused)
        return false;
      throw error;
    } finally {
      clearTimeout(watchdog);
    }
  }

  /** Check continued access while a directory read may still be waiting. */
  private async pollAccess()
  {
    if (!this.active || this.checking)
      return;
    this.checking = true;
    try {
      if (!await this.allowed())
        this.refuse();
    } catch {
      this.unavailable();
    } finally {
      this.checking = false;
    }
  }

  /** End the subscription after notifying a connected reader that access has ended. */
  private refuse()
  {
    this.active = false;
    if (this.socket.readyState !== this.socket.OPEN)
      return;
    const reply = { ...this.envelope(), type: MemberFeed.Refused };
    this.send(reply);
    this.socket.close(SocketClose.Refused, 'subscription refused');
  }

  /** Ask a slow reader to resume from the last change it received. */
  private slow()
  {
    this.active = false;
    const details = { operation: DirectoryLog.Backpressure, position: this.position };
    this.logger.info(details, 'member subscriber needs resync');
    // Do not advance past a dropped change. The projection retains every position.
    const reply = { ...this.envelope(), type: MemberFeed.Resync };
    this.send(reply);
    this.socket.close(SocketClose.RetryLater, 'resume from last received position');
  }

  /** Send a new generation and reset the position after a repaired replay. */
  private reload(nextGeneration: number)
  {
    this.active = false;
    this.generation = nextGeneration;
    this.position = 0;
    const reply = { ...this.envelope(), type: MemberFeed.Resync };
    this.send(reply);
    this.socket.close(SocketClose.RetryLater, 'restart from position 0');
  }

  /** Stop sending when the socket closes or the last access check expires. */
  private connected()
  {
    return this.active && this.socket.readyState === this.socket.OPEN
      && performance.now() < this.leaseUntil;
  }

  /** Read ordered changes, recheck access and report when the reader has caught up. */
  private async drain()
  {
    const { options } = this;
    if (!options || this.running || !this.active)
      return;
    this.running = true;
    try {
      do {
        this.dirty = false;
        const currentGeneration = await options.feed.generation();
        if (currentGeneration !== this.generation) {
          this.reload(currentGeneration);
          return;
        }
        if (!await this.allowed()) {
          this.refuse();
          return;
        }
        const rows = await options.feed.read(options.binding.silo, this.position);
        if (!this.connected())
          return;
        for (const row of rows) {
          if (this.socket.bufferedAmount > maximumQueuedBytes) {
            this.slow();
            return;
          }
          const reply = { ...this.envelope(), type: MemberFeed.Changed, ...row };
          this.send(reply);
          this.position = row.position;
          await yieldIo();
          if (!this.connected())
            return;
        }
        if (rows.length === memberPageRows)
          this.dirty = true;
      } while (this.dirty && this.active);
      if (this.active && !this.ready) {
        const reply = { ...this.envelope(), type: MemberFeed.Ready };
        this.send(reply);
        this.ready = true;
      }
    } finally {
      this.running = false;
    }
  }

  /** Schedule a read and stop delivery if the projection becomes unavailable. */
  private wake()
  {
    this.dirty = true;
    /** Keep the socket error independent of the failed projection query. */
    const failed = () =>
    {
      this.active = false;
      const details = { operation: DirectoryLog.Read };
      this.logger.error(details, 'members feed unavailable');
      this.socket.close(SocketClose.Failure, membersUnavailable);
    };
    const reading = this.drain();
    void reading.catch(failed);
  }

  /** Refresh permission and look for changes even without a database notice. */
  private poll()
  {
    void this.pollAccess();
    this.wake();
  }

  /** Check the requested position against the projection before starting delivery. */
  async subscribe(since: number, requestedGeneration?: number)
  {
    if (this.subscribed) {
      this.refuse();
      return;
    }
    this.subscribed = true;
    this.position = since;
    const { options } = this;
    if (!options) {
      this.refuse();
      return;
    }
    this.generation = await options.feed.generation();
    if (!await this.allowed()) {
      this.refuse();
      return;
    }
    if (since > 0 && requestedGeneration !== this.generation) {
      this.reload(this.generation);
      return;
    }
    if (since > await options.feed.head(options.binding.silo)) {
      this.refuse();
      return;
    }
    if (this.socket.readyState !== this.socket.OPEN)
      return;
    this.active = true;
    this.wake();
  }
}

/** Accept one directory subscription and release its listener and timer when the socket closes. */
export function memberSubscription(
  socket: WebSocket,
  session: SessionData,
  config: AuthConfig,
  logger: FastifyBaseLogger,
  options?: RealtimeOptions,
)
{
  const subscription = new DirectorySubscription(socket, session, config, logger, options);
  return subscription.subscribe.bind(subscription);
}
