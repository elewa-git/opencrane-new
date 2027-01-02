/** @file Admit read-only desktop sessions and record refusals or the end of a view. */
import { ViewRefusal, ViewStop } from '@opencrane/events-computers-viewing/views';
import type {
  ViewRefusalReason,
  ViewStopReason as StopReason,
} from '@opencrane/events-computers-viewing/views.types';
import {
  viewRequestHeader, viewRequestMarker, ViewCloseCode,
} from '@opencrane/protocol-computers-viewing/values';
import { ViewSessions } from './viewing/view-sessions.ts';
import type { ViewTicket as Ticket } from './viewing/view-sessions.types.ts';
import { LiveViewSession } from './viewing/view-session.ts';
import { hasRoom } from './viewing/view-delivery.ts';
import { ViewOperation, viewTiming } from './viewing/view-timing.ts';
import {
  checkFailureDetails, checkOutcome, leaseCheckDetails,
} from '@opencrane/computers-viewing/lease';
import { timeStage, ViewOutcome, ViewPhase, ViewStage } from '@opencrane/computers-viewing/timing';
import { viewerStream, desktopStream } from '@opencrane/computers-rfb/streams';
import { confirmAccess, deadline, monotonicClock, ViewAccessUnconfirmed } from '@opencrane/computers-viewing/lease';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { readSessionCookie } from '@opencrane/auth-sessions';
import type { LiveViewOptions } from '@opencrane/computers-viewing/options';
import { envelope } from '@opencrane/event-store/model-event';
import { viewAccess, ViewCheckUnavailable } from '@opencrane/computers-viewing/access';

const admissionPath = /^\/api\/conversations\/([\w-]{1,200})\/view$/u;
/** Recognise desktop view sockets, so the shared socket server leaves them to this route. */
export const liveViewPath = /^\/ws\/conversations\/([\w-]{1,200})\/view$/u;
type Computer = Awaited<ReturnType<typeof viewAccess>>;
type Timing = ReturnType<typeof viewTiming>;
interface StartAudit {
  started: ReturnType<typeof envelope>;
  auditData: Omit<Computer, 'podUid'> & {
    sessionId: string;
    memberId: string;
    conversationId: string;
    expiresAt: string;
  };
  sequence: number;
}
interface ViewerSession {
  request: IncomingMessage;
  socket: Duplex;
  head: Buffer;
  ticket: Ticket;
  computer: Computer;
  audit: StartAudit;
  expiresAt: number;
  timing: Timing;
  upgradeAt: number;
  lifetime: LiveViewSession<Computer>;
  release: () => void;
  upstream?: Duplex;
  upstreamAt?: number;
  viewer?: WebSocket;
}
/** Tell the browser why delivery stopped using the existing WebSocket close codes. */
function closeCode(reason: StopReason): number
{
  if (reason === ViewStop.AccessChanged || reason === ViewStop.Expired) {
    return ViewCloseCode.AccessChanged;
  }
  if (reason === ViewStop.Unavailable) {
    return ViewCloseCode.AccessCheckFailed;
  }
  if (reason === ViewStop.SlowViewer) {
    return 1013;
  }
  return 1000;
}

// Check sign-in separately so an Origin refusal still records a signed-in attempt.
/** Read the browser session and treat an invalid cookie as anonymous. */
function readViewSession(app: FastifyInstance, config: AuthConfig, headers: IncomingHttpHeaders) {
  try {
    const selected = readSessionCookie(config, headers.cookie);
    if (!selected || !isOrganisationSession(config, selected.session)) {
      return undefined;
    }
    return selected;
  } catch (error) {
    app.log.debug({ operation: ViewOperation.Session, err: error }, 'Invalid view session');
    return undefined;
  }
}

/** Handle refusals before the browser has a desktop connection. */
function createViewRefusal(app: FastifyInstance, options?: LiveViewOptions) {
  /** Log anonymous attempts privately and audit refusals for signed-in members. */
  async function refusal(
    authenticated: boolean, reason: ViewRefusalReason,
    conversationId?: string, memberId?: string,
  ) {
    const attemptId = randomUUID();
    if (!authenticated) {
      app.log.info({ operation: ViewOperation.Refusal, attemptId, reason }, 'Anonymous view refusal');
      return attemptId;
    }
    try {
      if (!options) throw new Error('Audit unavailable');
      const event = envelope(options.silo, `view-${attemptId}`, 'computer.view_refused',
        { attemptId, reason, ...(conversationId ? { conversationId } : {}) });
      event.source = 'opencrane-server';
      event.principal = memberId
        ? { kind: 'human', id: memberId }
        : { kind: 'system', id: 'anonymous-view' };
      const result = await options.store.append({ event, expectedSequence: 0 });
      if (result.status !== 'appended') throw new Error('Audit unavailable');
    } catch (error) {
      app.log.error({ operation: ViewOperation.Refusal, attemptId, reason, err: error },
        'View refusal audit unavailable');
    }
    return attemptId;
  }
  return refusal;
}

/** Register the desktop ticket route, WebSocket upgrade handler and shutdown cleanup. */
export function registerLiveView(app: FastifyInstance, config: AuthConfig, options?: LiveViewOptions) {
  const sessions = new ViewSessions();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false, autoPong: false,
    handleProtocols: () => 'binary' });
  const origin = new URL(config.redirectUri).origin;
  const refusal = createViewRefusal(app, options);
  const ticketBodyLimitBytes = 1_024;
  const millisecondsPerSecond = 1_000;
  const ticketRefused = 'refused';

  /** Issue one short-lived ticket after checking the session, origin and conversation access. */
  async function issueViewTicket(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    if (!options) {
      const response = reply.code(503);
      return response.send({ status: ViewRefusal.Unavailable });
    }
    let memberId: string | undefined;
    const sessionIdentity = readViewSession(app, config, request.headers);
    const authenticated = sessionIdentity !== undefined;
    const conversationId = admissionPath.exec(request.url)?.[1];
    const sessionId = randomUUID();
    const timing = viewTiming(app.log, sessionId);
    const admissionAt = performance.now();
    timing(ViewStage.Ticket, ViewOutcome.Started);
    try {
      if (!sessionIdentity)
        throw new Error('No session');
      const { session, cookie } = sessionIdentity;
      if (request.headers.origin !== origin)
        throw new Error('Wrong origin');
      if (!conversationId || request.headers[viewRequestHeader] !== viewRequestMarker)
        throw new Error('CSRF check failed');
      memberId = (await deadline(options.feed.memberId(options.silo, config.issuerUrl, session.sub))) ?? undefined;
      if (!memberId)
        throw new Error('Member required');
      const admittedMemberId = memberId;
      const admittedConversationId = conversationId;
      /** Recheck the same member and conversation if the first lookup is unavailable. */
      function checkMemberAccess()
      {
        return checkAccess(admittedMemberId, admittedConversationId, timing, ViewPhase.Admission);
      }
      await confirmAccess(checkMemberAccess);
      const identity = { cookie, memberId, conversationId, sessionId };
      const ticket = sessions.issueTicket(identity, session.exp * millisecondsPerSecond);
      timing(ViewStage.Ticket, ViewOutcome.Succeeded, performance.now() - admissionAt);
      return { ticket, sessionId };
    } catch (error) {
      if (error instanceof ViewAccessUnconfirmed || error instanceof ViewCheckUnavailable) {
        timing(ViewStage.Ticket, ViewStop.Unavailable, performance.now() - admissionAt);
        const attemptId = await refusal(authenticated, ViewRefusal.Unavailable, conversationId, memberId);
        const response = reply.code(503);
        return response.send({ status: ViewRefusal.Unavailable, attemptId });
      }
      timing(ViewStage.Ticket, ViewOutcome.Denied, performance.now() - admissionAt);
      const attemptId = await refusal(authenticated, ViewRefusal.Admission, conversationId, memberId);
      const response = reply.code(403);
      return response.send({ status: ticketRefused, attemptId });
    }
  }

  const ticketOptions = { bodyLimit: ticketBodyLimitBytes };
  app.post('/api/conversations/:conversationId/view', ticketOptions, issueViewTicket);
  if (!options) { wss.close(); return; }
  const accessOptions = options;
  /** Time each access check before admission or lease renewal. */
  async function checkAccess(
    memberId: string,
    conversationId: string,
    timing: ReturnType<typeof viewTiming>,
    phase: typeof ViewPhase[keyof typeof ViewPhase],
    sessionStartedAt?: number,
    leaseValidUntil?: () => number | undefined,
  ) {
    const checkedAtMonotonic = performance.now();
    async function runCheck() {
      return deadline(viewAccess(accessOptions, memberId, conversationId));
    }
    /** Record how long the check took and when access expires. */
    function reportCheckSucceeded(durationMs: number) {
      const details = leaseCheckDetails(
        phase, checkedAtMonotonic, leaseValidUntil?.(), sessionStartedAt,
      );
      timing(ViewStage.Check, ViewOutcome.Succeeded, durationMs, details);
    }
    /** Record the failed stage without exposing the underlying error. */
    function reportCheckFailed(error: Error | undefined, durationMs: number)
    {
      const outcome = checkOutcome(error);
      const validUntilAt = leaseValidUntil?.();
      const failure = checkFailureDetails(
        phase, checkedAtMonotonic, validUntilAt, sessionStartedAt, error,
      );
      timing(ViewStage.Check, outcome, durationMs, failure);
    }
    return timeStage(runCheck, undefined, reportCheckSucceeded, reportCheckFailed);
  }
  function redeem(headers: IncomingHttpHeaders, conversationId: string, cookie: string) {
    const protocols = headers['sec-websocket-protocol']?.split(',').map(s => s.trim());
    const key = protocols?.[1] ?? '';
    const ticket = sessions.takeTicket(key);
    if (protocols?.[0] !== 'binary' || !ticket || ticket.cookie !== cookie
      || ticket.redeemBy <= Date.now() || ticket.conversationId !== conversationId) {
      throw new Error('Invalid ticket');
    }
    return ticket;
  }
  /** Save the start of the session before sending desktop data. */
  async function appendStartAudit(ticket: Ticket, computer: Computer, timing: Timing) {
    const { podUid: _podUid, ...identity } = computer;
    const auditData = {
      ...identity, sessionId: ticket.sessionId, memberId: ticket.memberId,
      conversationId: ticket.conversationId, expiresAt: new Date(ticket.expires).toISOString(),
    };
    const started = envelope(accessOptions.silo, `view-${ticket.sessionId}`,
      'computer.view_started', auditData);
    started.source = 'opencrane-server';
    started.principal = { kind: 'human', id: ticket.memberId };
    started.correlation = { conversation: ticket.conversationId };
    const command = { event: started, expectedSequence: 0 };
    async function append() {
      const result = await accessOptions.store.append(command);
      if (result.status !== 'appended') throw new Error('Audit unavailable');
      return result;
    }
    /** Mark the start of the audit write. */
    function reportStarted() {
      timing(ViewStage.Audit, ViewOutcome.Started);
    }
    /** Report the time taken to save the start record. */
    function reportSucceeded(durationMs: number) {
      timing(ViewStage.Audit, ViewOutcome.Succeeded, durationMs);
    }
    /** Report the failed write before refusing the connection. */
    function reportFailed(_error: Error | undefined, durationMs: number)
    {
      timing(ViewStage.Audit, ViewOutcome.Failed, durationMs);
    }
    const result = await timeStage(append, reportStarted, reportSucceeded, reportFailed);
    return { started, auditData, sequence: result.sequence };
  }

  type StartViewerSessionOptions = {
    request: IncomingMessage; socket: Duplex; head: Buffer; ticket: Ticket;
    computer: Computer; audit: StartAudit; expiresAt: number; timing: Timing; upgradeAt: number;
  };
  /** Reserve a viewing slot after the start audit and watch for the browser disconnecting. */
  function startViewerSession(options: StartViewerSessionOptions) {
    const { request, socket, head, ticket, computer, audit, expiresAt, timing, upgradeAt } = options;
    /** Recheck access for the same browser and computer after the audit write. */
    function check(
      phase: typeof ViewPhase.AfterAudit | typeof ViewPhase.Renewal, startedAt: number,
      validUntil: () => number | undefined,
    ) {
      return checkAccess(ticket.memberId, ticket.conversationId, timing, phase,
        startedAt, validUntil);
    }
    function open() {
      void openDesktop(session);
    }
    function stop(reason: StopReason) {
      stopSession(session, reason);
    }
    /** Release the viewing slot if the browser leaves before the WebSocket opens. */
    function disconnected() {
      stopSession(session, ViewStop.Disconnected);
    }
    const steps = { check, openDesktop: open, stop };
    const lifetime = new LiveViewSession(computer, expiresAt, timing, steps);
    const release = sessions.ownSession(stop);
    const session: ViewerSession = {
      request, socket, head, ticket, computer, audit, expiresAt, timing, upgradeAt,
      lifetime, release,
    };
    socket.once('close', disconnected);
    if (socket.destroyed) {
      stopSession(session, ViewStop.Disconnected);
      return;
    }
    lifetime.start();
  }

  /** Open the Computer connection only while access holds, then upgrade the browser socket. */
  async function openDesktop(session: ViewerSession) {
    if (!canOpenDesktop(session)) return;
    session.upstreamAt = performance.now();
    const { timing } = session;
    function open() {
      return accessOptions.open(session.computer, timing);
    }
    /** Mark the start of the connection to the desktop. */
    function reportStarted() {
      timing(ViewStage.Open, ViewOutcome.Started);
    }
    /** Report how long the desktop took to accept the connection. */
    function reportSucceeded(durationMs: number) {
      timing(ViewStage.Open, ViewOutcome.Succeeded, durationMs);
    }
    /** Record the failed connection before closing the viewer. */
    function reportFailed(_error: Error | undefined, durationMs: number)
    {
      timing(ViewStage.Open, ViewOutcome.Failed, durationMs);
    }
    try {
      const upstream = await timeStage(open, reportStarted, reportSucceeded, reportFailed);
      session.upstream = upstream;
      if (session.lifetime.isStopped() || session.socket.destroyed || upstream.destroyed) {
        upstream.destroy();
        stopSession(session, ViewStop.Upstream);
        return;
      }
      function connected(viewer: WebSocket) {
        connectViewer(session, viewer);
      }
      wss.handleUpgrade(session.request, session.socket, session.head, connected);
    } catch {
      stopSession(session, ViewStop.Upstream);
    }
  }

  /** Stop expired sessions and require a current viewing lease before opening the desktop. */
  function canOpenDesktop(session: ViewerSession) {
    if (session.lifetime.isStopped()) return false;
    const now = monotonicClock.now();
    if (now >= session.expiresAt) {
      stopSession(session, ViewStop.Expired);
      return false;
    }
    return session.lifetime.lease.allows(now);
  }

  /** Connect the viewer to the desktop and stop delivery if either connection fails. */
  function connectViewer(session: ViewerSession, viewer: WebSocket) {
    session.viewer = viewer;
    const { timing } = session;
    const upstream = session.upstream;
    if (!upstream) throw new Error('Desktop missing');
    session.lifetime.delivery.attach(viewer, upstream);
    timing(ViewStage.Upgrade, ViewOutcome.Succeeded, performance.now() - session.upgradeAt);
    let pingWindow = Date.now();
    let pings = 0;
    /** Answer pings while the viewer keeps up and stays within the ping limit. */
    function pong(bytes: Buffer) {
      if (session.lifetime.isStopped()) return;
      if (Date.now() - pingWindow >= 1000) {
        pingWindow = Date.now();
        pings = 0;
      }
      pings++;
      if (pings > 16 || !hasRoom(viewer, bytes.length + 2)) {
        stopSession(session, ViewStop.SlowViewer);
        return;
      }
      viewer.pong(bytes);
    }
    /** End the session if the viewer sends an invalid desktop message. */
    function protocolFault() {
      stopSession(session, ViewStop.Protocol);
    }
    /** Stop the desktop connection when the viewer closes its WebSocket. */
    function disconnected() {
      stopSession(session, ViewStop.Disconnected);
    }
    /** End the view if the Computer connection closes or fails. */
    function upstreamFault() {
      stopSession(session, ViewStop.Upstream);
    }
    function forwardViewer(bytes: Buffer) {
      session.lifetime.delivery.toDesktop(bytes);
    }
    const accept = viewerStream(forwardViewer, protocolFault);
    function receiveViewer(bytes: RawData, binary: boolean) {
      if (!binary || !Buffer.isBuffer(bytes)) {
        protocolFault();
        return;
      }
      accept(bytes);
    }
    let receivedBytes = false;
    let forwardedFrame = false;
    /** Time the first display frame delivered after browser setup. */
    function forwardDisplay(bytes: Buffer, setup: boolean) {
      const delivered = session.lifetime.delivery.toBrowser(bytes, setup);
      if (delivered && !setup && !forwardedFrame) {
        forwardedFrame = true;
        timing(ViewStage.BrowserFrame, ViewOutcome.Succeeded, performance.now() - session.upstreamAt!);
      }
    }
    const display = desktopStream(forwardDisplay, protocolFault);
    /** Measure the wait for the first bytes and pass each block to the decoder. */
    function receiveDesktop(bytes: Buffer) {
      if (!receivedBytes) {
        receivedBytes = true;
        timing(ViewStage.UpstreamBytes, ViewOutcome.Succeeded, performance.now() - session.upstreamAt!);
      }
      display(bytes);
    }
    viewer.on('ping', pong);
    viewer.on('error', protocolFault);
    viewer.on('close', disconnected);
    viewer.on('message', receiveViewer);
    upstream.on('error', upstreamFault);
    upstream.on('end', upstreamFault);
    upstream.on('close', upstreamFault);
    upstream.on('data', receiveDesktop);
  }

  /** Stop delivery once and release both ends of the desktop connection. */
  function stopSession(session: ViewerSession, reason: StopReason) {
    if (!session.lifetime.stop(reason)) return;
    session.release();
    session.upstream?.destroy();
    if (session.viewer) {
      const viewer = session.viewer;
      viewer.close(closeCode(reason), reason);
      function terminate() {
        viewer.terminate();
      }
      const reap = setTimeout(terminate, 1000);
      reap.unref();
      function clearReap() {
        clearTimeout(reap);
      }
      viewer.once('close', clearReap);
    } else {
      session.timing(ViewStage.Upgrade, reason, performance.now() - session.upgradeAt);
      session.socket.destroy();
    }
    void appendStopAudit(session, reason);
  }

  /** Track the outstanding stop record so shutdown can wait for it. */
  function appendStopAudit(session: ViewerSession, reason: StopReason) {
    const { started, auditData, sequence } = session.audit;
    const event = {
      ...started, id: randomUUID(), commandId: randomUUID(), type: 'computer.view_stopped',
      time: new Date().toISOString(), data: { ...auditData, reason },
    };
    /** Save the reason for stopping after the start record is available. */
    async function append() {
      try {
        const command = { event, expectedSequence: sequence };
        const result = await accessOptions.store.append(command);
        if (result.status !== 'appended') throw new Error('View stop audit unavailable');
      } catch {
        const details = { operation: ViewOperation.Stop, sessionId: session.ticket.sessionId };
        app.log.error(details, 'View stop audit unavailable');
      }
    }
    return sessions.recordStop(append);
  }

  /** Redeem the ticket, recheck access and record the start before opening a view. */
  async function handleViewerUpgrade(
    request: IncomingMessage, socket: Duplex, head: Buffer, conversationId: string,
  ) {
    function forbid() {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    }
    const upgradeAt = performance.now();
    let timing = viewTiming(app.log, randomUUID());
    let ticket: Ticket | undefined;
    const sessionIdentity = readViewSession(app, config, request.headers);
    const authenticated = sessionIdentity !== undefined;
    try {
      if (!sessionIdentity) throw new Error('No session');
      if (request.headers.origin !== origin) throw new Error('Wrong origin');
      ticket = redeem(request.headers, conversationId, sessionIdentity.cookie);
      const expiresAt = monotonicClock.now() + (ticket.expires - Date.now());
      timing = viewTiming(app.log, ticket.sessionId);
      timing(ViewStage.Upgrade, ViewOutcome.Started);
      const admitted = ticket;
      /** Check that the ticket holder still has access at the socket upgrade. */
      function check() {
        return checkAccess(admitted.memberId, conversationId, timing, ViewPhase.Upgrade);
      }
      const computer = await confirmAccess(check);
      const audit = await appendStartAudit(ticket, computer, timing);
      startViewerSession({ request, socket, head, ticket, computer, audit,
        expiresAt, timing, upgradeAt });
    } catch (error) {
      timing(ViewStage.Upgrade, ViewOutcome.Failed, performance.now() - upgradeAt);
      if (error instanceof ViewAccessUnconfirmed) {
        await refusal(authenticated, ViewRefusal.Unavailable, conversationId, ticket?.memberId);
        socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      } else {
        await refusal(authenticated, ViewRefusal.Upgrade, conversationId, ticket?.memberId);
        forbid();
      }
    }
  }

  /** Handle only desktop upgrades and reserve capacity before checking the ticket. */
  function viewerUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    const match = liveViewPath.exec(request.url ?? '');
    if (!match?.[1]) return;
    function socketError() {
      socket.destroy();
    }
    socket.on('error', socketError);
    const conversationId = match[1];
    function start() {
      return handleViewerUpgrade(request, socket, head, conversationId);
    }
    /** Record the refusal and close the socket when all viewing slots are occupied. */
    async function refuseCapacity() {
      const authenticated = readViewSession(app, config, request.headers) !== undefined;
      await refusal(authenticated, ViewRefusal.Capacity, conversationId);
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    }
    void sessions.open(start, refuseCapacity);
  }
  app.server.on('upgrade', viewerUpgrade);
  async function shutdown() {
    await sessions.shutdown();
    wss.close();
  }
  app.addHook('preClose', shutdown);
}
