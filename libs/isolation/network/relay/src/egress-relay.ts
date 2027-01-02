/** @file Reserve each permit once and stop forwarding when access expires or is revoked. */
import type { Socket } from 'node:net';

import { egressDestinationSchema } from '@opencrane/events-egress';
import {
  connectEgressDestination,
  systemTransport,
  type EgressTransport,
} from '@opencrane/isolation-network-egress/guard';
import type {
  CloseReason, CloseRecord, Destination, EgressCloseRecord, Prepare, RecheckReason, Registration,
  RelayHost, RelayListener,
} from './egress-relay.types.ts';

// Leave time for socket teardown inside the two-second outage limit.
const proofLifetimeMs = 1900;

/** Tell the relay why access was lost, so its close record gives the correct reason. */
export class EgressRecheckFailure<Cause> extends Error
{
  /** Keep Error's original, non-enumerable cause without adding another property. */
  declare readonly cause: Cause;
  /** Tell a withdrawn permission apart from a check that could not finish. */
  readonly reason: RecheckReason;
  /** Preserve why an access check ended a connection. */
  constructor(reason: RecheckReason, cause: Cause)
  {
    super('egress_recheck_failed', { cause });
    this.reason = reason;
  }
}

class Relay {
  readonly listener: RelayListener;
  private incoming?: Socket;
  private upstream?: Socket;
  private address: string | null = null;
  private connectedAt: number | null = null;
  private closed = false;
  private checking = false;
  private pending: Promise<void> | undefined;
  private readonly watch: NodeJS.Timeout;
  private watchdog: NodeJS.Timeout | undefined;
  expiry: NodeJS.Timeout | undefined;
  private proofDeadline: number;

  readonly registration: Registration;
  private readonly registeredAt: number;
  private readonly onClose: CloseRecord;
  private readonly transport: EgressTransport;

  /** Set up one listener and the lifetime of its access checks. */
  constructor(registration: Registration, registeredAt: number,
    onClose: CloseRecord, host: RelayHost)
  {
    const started = registration.proofStartedAt ?? performance.now();
    this.proofDeadline = started + proofLifetimeMs;
    this.registration = registration;
    this.registeredAt = registeredAt;
    this.onClose = onClose;
    this.transport = host.transport ?? systemTransport;
    this.listener = host.createListener(this.accept.bind(this));
    this.watch = setInterval(this.check, 500);
    this.watch.unref();
    if (registration.recheck) this.watchProof();
  }

  /** End both sides of the connection and report its outcome only once. */
  close(reason: CloseReason) {
    if (this.closed) {
      return;
    }
    this.closed = true;
    clearInterval(this.watch);
    clearTimeout(this.watchdog);
    // Keep valid receipt times when the wall clock moves backwards.
    const closedAt = Math.max(Date.now(), this.registeredAt, this.connectedAt ?? 0);
    const record: EgressCloseRecord = {
      permitId: this.registration.permitId, host: this.registration.host,
      port: this.registration.port, address: this.address, reason,
      bytesSent: this.upstream?.bytesWritten ?? 0,
      bytesReceived: this.incoming?.bytesWritten ?? 0,
      registeredAt: this.registeredAt, connectedAt: this.connectedAt, closedAt,
    };
    this.incoming?.destroy();
    this.upstream?.destroy();
    try {
      this.onClose(record);
    } catch {
      // Keep callback failures from interrupting closure or causing a second record.
    }
  }

  /** Stop accepting connections and let the caller wait for the pending check. */
  stop(reason: CloseReason) {
    this.close(reason);
    clearTimeout(this.expiry);
    this.listener.close();
    return this.pending;
  }

  /** Close the relay when the last proof of access expires. */
  private watchProof = () => {
    const remaining = this.proofDeadline - performance.now();
    if (remaining <= 0) {
      this.close('unavailable');
      return;
    }
    this.watchdog = setTimeout(this.watchProof, remaining);
    this.watchdog.unref();
  };

  /** Keep at most one access check in progress for this relay. */
  private check = () => {
    if (this.checking || this.closed || !this.registration.recheck) return;
    this.checking = true;
    const started = performance.now();
    const checking = this.refreshOrClose(started);
    this.pending = checking.finally(this.checked);
  };
  /** Count time spent checking access against the lifetime of the result. */
  private async refresh(started: number) {
    await this.registration.recheck!();
    if (this.closed) return;
    if (performance.now() >= this.proofDeadline) {
      this.close('unavailable');
      return;
    }
    // Date proof from the start of its reads, never from a delayed reply.
    this.proofDeadline = started + proofLifetimeMs;
    clearTimeout(this.watchdog);
    this.watchProof();
  }
  /** Close the connection when a check fails without exposing its private cause. */
  private async refreshOrClose(started: number)
  {
    try
    {
      await this.refresh(started);
    }
    catch (error)
    {
      const reason = error instanceof EgressRecheckFailure ? error.reason : 'unavailable';
      this.close(reason);
    }
  }
  /** Allow another check after the previous attempt settles. */
  private checked = () => {
    this.checking = false;
    this.pending = undefined;
  };

  /** Accept only the first connection while the permit is still valid. */
  private accept(socket: Socket) {
    if (this.closed || this.incoming || Date.now() >= this.registration.expiresAt) {
      socket.destroy();
      return;
    }
    this.incoming = socket;
    socket.on('error', this.failed);
    socket.on('end', this.finished);
    socket.on('close', this.finished);
    void this.forwardOrClose(socket);
  }

  /** Report normal socket closure from either end of the relay. */
  private finished = () => {
    this.close('finished');
  };
  /** Record a socket failure before ending the connection. */
  private failed = () => {
    this.close('failed');
  };
  /** Distinguish a failed upstream connection from a refused request. */
  private async forwardOrClose(socket: Socket)
  {
    try
    {
      await this.forward(socket);
    }
    catch (error)
    {
      if (error instanceof Error && error.message === 'egress_connect_refused')
      {
        this.close('failed');
        return;
      }
      this.close('refused');
    }
  }

  /** Track the upstream socket so a concurrent close also ends that connection. */
  private connect = (address: string, port: number) => {
    this.address = address;
    const upstream = this.transport.connect(address, port);
    this.upstream = upstream;
    upstream.on('error', this.failed);
    upstream.on('end', this.finished);
    upstream.on('close', this.finished);
    // Destroy a socket returned after a close inside an injected connector.
    if (this.closed) {
      upstream.destroy();
    }
    return upstream;
  };

  /** Check the requested destination before forwarding traffic. */
  private async forward(socket: Socket) {
    const transport = { resolve: this.transport.resolve, connect: this.connect };
    const destination = { host: this.registration.host, port: this.registration.port };
    const result = await connectEgressDestination(socket, destination, transport);
    if (this.closed || Date.now() >= this.registration.expiresAt) {
      result.upstream.destroy();
      this.close('expired');
      return;
    }
    this.connectedAt = Math.max(Date.now(), this.registeredAt);
    result.upstream.write(result.initialData);
    socket.pipe(result.upstream);
    result.upstream.pipe(socket);
  }
}

/** Keep each local port reserved until its permit expires, even after the client leaves. */
export class EgressRelayRegistry
{
  private stopped = false;
  private readonly permits = new Set<string>();
  private readonly relays = new Map<string, Relay>();
  private readonly closing: Promise<void>[] = [];

  private readonly onClose: CloseRecord;
  private readonly host: RelayHost;
  private readonly prepare: Prepare | undefined;

  /** Keep each set of permits with its own transport and close handler. */
  constructor(onClose: CloseRecord, host: RelayHost, prepare?: Prepare)
  {
    this.onClose = onClose;
    this.host = host;
    this.prepare = prepare;
  }

  /** Reserve the permit before waiting for its listener. */
  async register(request: Registration): Promise<string> {
    const requestedDestination = { host: request.host, port: request.port };
    const destination = egressDestinationSchema.parse(requestedDestination);
    const registeredAt = Date.now();
    const lifetime = request.expiresAt - registeredAt;
    if (!Number.isFinite(lifetime) || lifetime <= 0 || lifetime > 60_000 ||
        this.stopped || !request.permitId || this.permits.has(request.permitId)) {
      throw new Error('egress_registration_refused');
    }
    // Reserve before awaiting the listener, so concurrent registrations cannot reuse a permit.
    this.permits.add(request.permitId);
    const cancelPreparation = await this.prepare?.(request);
    try {
      await request.confirm?.();
      if (this.stopped) throw new Error('egress_registration_refused');
    } catch (error) {
      cancelPreparation?.();
      throw error;
    }
    const registration = { ...request, ...destination };
    const relay = new Relay(registration, registeredAt, this.onClose, this.host);
    this.relays.set(request.permitId, relay);
    const relays = this.relays;
    /** Release the listener when the permit expires. */
    function expire() {
      relay.close('expired');
      relay.listener.close();
      relays.delete(request.permitId);
    }
    const timer = setTimeout(expire, request.expiresAt - Date.now());
    relay.expiry = timer;
    timer.unref();
    try {
      return await relay.listener.open();
    } catch (cause) {
      clearTimeout(timer);
      relay.close('failed');
      relay.listener.close();
      this.relays.delete(request.permitId);
      throw new Error('egress_registration_refused', { cause });
    }
  }

  /** End the connection for a specific permit. */
  closePermit(permitId: string) {
    this.relays.get(permitId)?.close('revoked');
  }

  /** Close connections to the selected host and port. */
  closeDestination(destination: Destination) {
    const parsed = egressDestinationSchema.parse(destination);
    for (const relay of this.relays.values()) {
      if (relay.registration.host === parsed.host && relay.registration.port === parsed.port) {
        relay.close('revoked');
      }
    }
  }

  /** Stop all relays and retain any checks still in progress. */
  closeAll(reason: RecheckReason = 'revoked') {
    this.stopped = true;
    for (const relay of this.relays.values()) {
      const pending = relay.stop(reason);
      if (pending) this.closing.push(pending);
    }
    this.relays.clear();
  }

  /** Let shutdown wait for checks on relays that have already closed. */
  waitForChecks() {
    return Promise.all(this.closing);
  }
}
