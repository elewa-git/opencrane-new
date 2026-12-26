/** @file Send ordered directory changes while the member retains current admin access. */
import { setImmediate as yieldIo } from 'node:timers/promises';
import type { WebSocket } from 'ws';
import type { FastifyBaseLogger } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth/session';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import type { connectMemberFeed } from '@opencrane/projections/postgres';
import { MemberFeed } from '@opencrane/protocol-people-updates/values';
import type { RealtimeMessage } from '@opencrane/protocol-people-updates/types';

import type { ChatOptions } from '../chat/options.ts';

/** Supply the member projection, its access checks and optional conversation settings. */
export interface RealtimeOptions
{
  /** Enable conversation subscriptions when chat is configured. */
  chat?: ChatOptions;
  /** Read the current access events or refuse delivery when the store is absent. */
  store?: EventStore | undefined;
  /** Find the signed-in member and read ordered directory updates. */
  feed: Awaited<ReturnType<typeof connectMemberFeed>>;
  /** Restrict reads and permission checks to this organisation. */
  binding: Binding;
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
  let position = 0, generation = 0;
  let active = false, running = false, dirty = false, subscribed = false, ready = false;
  /** Send one checked reply on the current socket. */
  const send = (message: RealtimeMessage) => socket.send(JSON.stringify(message));
  /** Capture the current position and generation for the next directory reply. */
  function envelope()
  {
    return { version: MemberFeed.Version, topic: MemberFeed.Topic, position, generation };
  }
  let memberId: string | undefined;
  let checking = false;
  let leaseUntil = 0;
  /** Confirm the current role and permission before another batch can leave. */
  async function allowed() {
    if (!options?.store || !isOrganisationSession(config, session)
      || session.exp * 1000 <= Date.now()) return false;
    const deadline = performance.now() + 1500;
    /** Stop delivery if the access check takes too long. */
    function expire() {
      active = false;
      socket.close(1013, 'members access unavailable');
    }
    const watchdog = setTimeout(expire, 1500);
    try {
      memberId ??= await options.feed.memberId(options.binding.silo, config.issuerUrl, session.sub);
      if (!memberId) return false;
      await readActiveMember(options.store, options.binding, memberId, 'admin');
      if (performance.now() >= deadline || socket.readyState !== socket.OPEN) return false;
      leaseUntil = deadline;
      return true;
    } catch (error) {
      if (error instanceof MemberAccessRefused) return false;
      throw error;
    } finally {
      clearTimeout(watchdog);
    }
  }
  /** Check continued access while a directory read may still be waiting. */
  async function pollAccess() {
    if (!active || checking) return;
    checking = true;
    try {
      if (!await allowed()) refuse();
    } catch {
      active = false;
      socket.close(1013, 'members access unavailable');
    } finally {
      checking = false;
    }
  }
  /** End the subscription after notifying a connected reader that access has ended. */
  function refuse() {
    active = false;
    if (socket.readyState !== socket.OPEN) return;
    send({ ...envelope(), type: MemberFeed.Refused });
    socket.close(1008, 'subscription refused');
  }
  /** Ask a slow reader to resume from the last change it received. */
  function slow() {
    active = false;
    logger.info({ operation: 'members.backpressure', position }, 'member subscriber needs resync');
    // Do not advance past a dropped delta. The durable projection keeps every state.
    send({ ...envelope(), type: MemberFeed.Resync });
    socket.close(1013, 'resume from last received position');
  }
  /** Send a new generation and reset the position after a repaired replay. */
  function reload(nextGeneration: number) {
    active = false;
    generation = nextGeneration;
    position = 0;
    send({ ...envelope(), type: MemberFeed.Resync });
    socket.close(1013, 'restart from position 0');
  }
  /** Stop sending when the socket closes or the last access check expires. */
  const connected = () => active && socket.readyState === socket.OPEN
    && performance.now() < leaseUntil;
  /** Read ordered changes, recheck access and report when the reader has caught up. */
  async function drain() {
    if (!options || running || !active) return;
    running = true;
    try {
      do {
        dirty = false;
        const currentGeneration = await options.feed.generation();
        if (currentGeneration !== generation) { reload(currentGeneration); return; }
        if (!await allowed()) { refuse(); return; }
        const rows = await options.feed.read(options.binding.silo, position);
        if (!connected()) return;
        for (const row of rows) {
          if (socket.bufferedAmount > 64 * 1024) { slow(); return; }
          send({ ...envelope(), type: MemberFeed.Changed, ...row });
          position = row.position;
          await yieldIo();
          if (!connected()) return;
        }
        if (rows.length === 100) dirty = true;
      } while (dirty && active);
      if (active && !ready)
      {
        send({ ...envelope(), type: MemberFeed.Ready });
        ready = true;
      }
    } finally { running = false; }
  }
  /** Schedule a read and stop delivery if the projection becomes unavailable. */
  function wake() {
    dirty = true;
    void drain().catch(() => {
      active = false;
      logger.error({ operation: 'members.read' }, 'members feed unavailable');
      socket.close(1011, 'members unavailable');
    });
  }
  const unlisten = options?.feed.listen(wake);
  // Keep access checks running while a content read waits for PostgreSQL.
  /** Refresh permission and look for changes even without a database notice. */
  function poll() {
    void pollAccess();
    wake();
  }
  const permissions = setInterval(poll, 250);
  permissions.unref();
  socket.once('close', () => { active = false; unlisten?.(); clearInterval(permissions); });
  return async (since: number, requestedGeneration?: number) => {
    if (subscribed) { refuse(); return; }
    subscribed = true;
    position = since;
    if (!options) { refuse(); return; }
    generation = await options.feed.generation();
    if (!await allowed()) { refuse(); return; }
    if (since > 0 && requestedGeneration !== generation) { reload(generation); return; }
    if (since > await options.feed.head(options.binding.silo)) { refuse(); return; }
    if (socket.readyState !== socket.OPEN) return;
    active = true;
    wake();
  };
}
