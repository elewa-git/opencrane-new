/** @file Handle authenticated Server connections, turn requests and replayed Computer reports. */

import { recordIdPattern } from '@opencrane/events-fields/ids';
import type { approvalHolds } from '../turns/approval-holds.ts';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { record } from '../codex/http.ts';
import { wireReport, type BridgeReport } from '../reports/report-journal.ts';
import { parseTurn } from '../turns/input/turn-frame.ts';
import type { TurnDriver } from '../turns/driver/turn-driver.types.ts';
import { filePackets } from '../files/files.ts';

/** Connection state shared by the bridge and the active socket. */
export interface BridgeSocketState {
  /** Current connection to Server when present. */
  socket?: WebSocket;
  /** Whether this connection has resumed report delivery. */
  resumed: boolean;
}

interface TurnRunnerPort {
  gate: { readonly closed: boolean };
  stopBridge(value: Record<string, unknown>,
    accept: (value: Record<string, unknown>) => void): Promise<Record<string, unknown>>;
  start(turn: ReturnType<typeof parseTurn>): Promise<void>;
  loadRecall?(value: Record<string, unknown>): Promise<Record<string, unknown>>;
  prepareRoutine(value: Record<string, unknown>): Promise<Record<string, unknown>>;
  interrupt(value: Record<string, unknown>, cleared?: () => void): Promise<void>;
  readArtifact?(value: Record<string, unknown>): Promise<Record<string, unknown>>;
  connectionLost(): void;
  acknowledge(sequence: unknown, value?: Record<string, unknown>): void;
}

/** Check the caller's credential before upgrading the connection. */
function verify(driver: TurnDriver, request: IncomingMessage) {
  try {
    const credential = driver.credential();
    let expected: Buffer;
    let actual = Buffer.from(String(request.headers['x-bridge-token'] ?? ''));
    if ('digest' in credential) {
      expected = Buffer.from(credential.digest, 'hex');
      const hash = createHash('sha256');
      hash.update(actual);
      actual = hash.digest();
    } else {
      expected = Buffer.from(credential.value);
    }
    if (credential.expiresAt <= Date.now() || expected.length !== actual.length
      || !timingSafeEqual(expected, actual)) return undefined;
    return { value: String(request.headers['x-bridge-token'] ?? ''),
      expiresAt: credential.expiresAt };
  } catch {
    return undefined;
  }
}

/** Read a complete incoming message from the WebSocket payload. */
function parseMessage(bytes: Buffer | ArrayBuffer | Buffer[]) {
  let messageBytes: Buffer;
  if (Buffer.isBuffer(bytes)) {
    messageBytes = bytes;
  } else if (Array.isArray(bytes)) {
    messageBytes = Buffer.concat(bytes);
  } else {
    messageBytes = Buffer.from(bytes);
  }
  return record(JSON.parse(messageBytes.toString()) as unknown);
}

/** Refuse delivery when no file receiver is installed. */
function receiveFileUnavailable() {
  return Promise.reject(new Error('File receiver unavailable'));
}

/** Bind a file transfer receiver to this Computer's driver. */
function createFileReceiver(driver: TurnDriver) {
  if (driver.file) {
    const receiveFile = driver.file.bind(driver);
    return filePackets(receiveFile);
  }
  return filePackets(receiveFileUnavailable);
}

/** Send the delivery result to the connection that initiated it. */
function sendFileReceipt(next: WebSocket, receipt: unknown) {
  if (receipt && next.readyState === next.OPEN) {
    next.send(JSON.stringify(receipt));
  }
}

/** Deliver an incoming file packet and return the receipt. */
async function deliverFile(
  next: WebSocket,
  receiveFile: ReturnType<typeof filePackets>,
  input: Record<string, unknown>,
) {
  try {
    const receipt = await receiveFile(input);
    sendFileReceipt(next, receipt);
  } catch {
    next.close(1008, 'File delivery refused');
  }
}

/** Wait for an interrupted turn to release its work. */
async function interruptTurn(
  input: Record<string, unknown>,
  runner: TurnRunnerPort,
  next: WebSocket,
) {
  try {
    /** Notify the requester when the interrupted work has cleared. */
    function cleared() {
      if (typeof input['threadId'] !== 'string') return;
      const receipt = { type: 'private_output_cleared', conversationId: input['conversationId'],
        turnId: input['turnId'], threadId: input['threadId'] };
      sendFileReceipt(next, receipt);
    }
    await runner.interrupt(input, cleared);
  } catch {
    next.close(1011, 'Interrupt unavailable');
  }
}

/** Prepare an unattended run and keep failures local to that request. */
async function prepareRoutine(input: Record<string, unknown>, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean) {
  try {
    if (!resumed) throw new Error('Bridge not resumed');
    const reply = await runner.prepareRoutine(input);
    sendFileReceipt(next, reply);
  } catch {
    // Keep other conversations running when only this preparation fails.
    const refusal = { type: 'routine_prepare_refused', id: input['id'] };
    sendFileReceipt(next, refusal);
  }
}

/** Load an authorised Recall session and send its result. */
async function loadRecall(input: Record<string, unknown>, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean) {
  const turnId = input['turnId'];
  if (typeof turnId !== 'string' || !recordIdPattern.test(turnId)) {
    next.close(1008, 'Invalid recall request');
    return;
  }
  try {
    if (!resumed || !runner.loadRecall) throw new Error('Private recall unavailable');
    const reply = await runner.loadRecall(input);
    sendFileReceipt(next, reply);
  } catch {
    const refusal = { type: 'recall_refused', turnId };
    sendFileReceipt(next, refusal);
  }
}

/** Begin private preparation for the incoming request. */
function preparePrivate(input: Record<string, unknown>, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean) {
  if (input['type'] === 'recall_load') {
    void loadRecall(input, runner, next, resumed);
    return true;
  }
  if (input['type'] === 'routine_prepare') {
    void prepareRoutine(input, runner, next, resumed);
    return true;
  }
  return false;
}

/** Apply the approval answer to the matching pending request. */
function settleApproval(input: Record<string, unknown>,
  approvals: ReturnType<typeof approvalHolds> | undefined) {
  const approvalId = input['approvalId'];
  const approvalState = input['state'];
  if (typeof approvalId === 'string' && /^[a-f0-9]{64}$/u.test(approvalId)
    && typeof approvalState === 'string') {
    void approvals?.settle(approvalId, approvalState);
  }
}

/** Check the resumed connection before accepting an approval result. */
function settleApprovalFrame(input: Record<string, unknown>, resumed: boolean,
  approvals: ReturnType<typeof approvalHolds> | undefined) {
  if (input['type'] !== 'approval_settled' || !resumed) return false;
  settleApproval(input, approvals);
  return true;
}

/** Report whether the original tool request is still held. */
function readRetainedCall(input: Record<string, unknown>, next: WebSocket,
  resumed: boolean, retainedCall: TurnDriver['retainedCall']) {
  if (input['type'] !== 'retained_call_read') return false;
  const approvalId = input['approvalId'];
  const readId = input['readId'];
  if (!resumed || typeof approvalId !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(approvalId) || typeof readId !== 'string' ||
      !/^[a-f0-9-]{36}$/u.test(readId)) {
    throw new Error('Invalid retained call read');
  }
  const signal = retainedCall?.(approvalId);
  sendFileReceipt(next, { type: 'retained_call_status', readId,
    ...(signal ? { signal } : {}) });
  return true;
}

/** Handle a signed transfer before ordinary report delivery resumes. */
function gateDispatch(input: Record<string, unknown>, next: WebSocket, runner: TurnRunnerPort) {
  const type = input['type'];
  if (type === 'bridge_gate') {
    /** Return the gate acknowledgement to the authenticated caller. */
    function reply(value: Record<string, unknown>) { sendFileReceipt(next, value); }
    // Reply on this authenticated socket before reports resume. Repeat on every signed gate
    // so a lost connection cannot lose acceptance and delay the root supervisor stop.
    const receipt = runner.stopBridge(input, reply);
    void receipt.then(reply);
    return true;
  }
  if (runner.gate.closed && (type === 'turn'
    || (typeof type === 'string' && type.startsWith('file_')))) return true;
  return false;
}

/** Route an incoming command to its owning turn operation. */
function dispatch(
  input: Record<string, unknown>,
  next: WebSocket,
  state: BridgeSocketState,
  runner: TurnRunnerPort,
  receiveFile: ReturnType<typeof filePackets>,
  sendReports: (since: unknown) => void,
  approvals: ReturnType<typeof approvalHolds> | undefined,
  retainedCall: TurnDriver['retainedCall'],
) {
  const type = input['type'];
  if (gateDispatch(input, next, runner)) return;
  if (type === 'resume') {
    sendReports(input['since']);
    approvals?.resume(input['approvalWaiting'] === true);
    return;
  }
  if (settleApprovalFrame(input, state.resumed, approvals)) return;
  if (readRetainedCall(input, next, state.resumed, retainedCall)) return;
  if (type === 'ack') {
    runner.acknowledge(input['sequence'], input);
    return;
  }
  if (typeof type === 'string' && type.startsWith('file_') && state.resumed) {
    void deliverFile(next, receiveFile, input);
    return;
  }
  if (type === 'turn' && state.resumed) {
    void runner.start(parseTurn(input));
    return;
  }
  if (preparePrivate(input, runner, next, state.resumed)) return;
  if (type === 'stop' && state.resumed) {
    void interruptTurn(input, runner, next);
    return;
  }
  throw new Error('Invalid message');
}

/** Associate close and message handlers with the current connection. */
function installHandlers(
  next: WebSocket,
  expiresAt: number,
  state: BridgeSocketState,
  driver: TurnDriver,
  runner: TurnRunnerPort,
  sendReports: (since: unknown) => void,
  approvals: ReturnType<typeof approvalHolds> | undefined,
) {
  if (state.socket) {
    state.resumed = false;
    runner.connectionLost();
    state.socket.terminate();
  }
  state.socket = next;
  state.resumed = false;
  const receiveFile = createFileReceiver(driver);
  const expiry = setTimeout(closeForCredentialExpiry(next),
    Math.max(1, expiresAt - Date.now()));
  /** Release turn state owned by a connection that closed. */
  function closed() {
    clearTimeout(expiry);
    if (state.socket !== next) return;
    delete state.socket;
    state.resumed = false;
    runner.connectionLost();
  }
  next.once('close', closed);
  next.on('error', terminateSocket(next));
  /** Ask the driver whether the original approval is still retained. */
  function retainedCall(approvalId: string) { return driver.retainedCall?.(approvalId); }
  next.on('message', receiveMessage(next, state, runner, receiveFile, sendReports, approvals,
    retainedCall));
}

/** Build a deadline handler for the credential used during connection setup. */
function closeForCredentialExpiry(next: WebSocket) {
  /** Close a connection whose authenticated credential has expired. */
  return function closeExpiredSocket() {
    next.close(4001, 'Credential expired');
  };
}

/** Provide a handler for an unrecoverable socket failure. */
function terminateSocket(next: WebSocket) {
  /** Terminate the connection when a socket error prevents a clean close. */
  return function terminateOnSocketError() {
    next.terminate();
  };
}

/** Read the requested artifact through the runner and reply on the same socket. */
async function replyArtifact(runner: TurnRunnerPort, next: WebSocket,
  input: Record<string, unknown>) {
  try {
    if (!runner.readArtifact || runner.gate.closed) throw new Error('Artifact read refused');
    sendFileReceipt(next, await runner.readArtifact(input));
  } catch { next.close(1011, 'Artifact read unavailable'); }
}

/** Build the message handler for this authenticated connection. */
function receiveMessage(
  next: WebSocket,
  state: BridgeSocketState,
  runner: TurnRunnerPort,
  receiveFile: ReturnType<typeof filePackets>,
  sendReports: (since: unknown) => void,
  approvals: ReturnType<typeof approvalHolds> | undefined,
  retainedCall: TurnDriver['retainedCall'],
) {
  /** Parse an incoming frame and dispatch it to the current session. */
  return function handleMessage(bytes: Buffer | ArrayBuffer | Buffer[]) {
    try {
      if (state.socket !== next) {
        return;
      }
      const input = parseMessage(bytes);
      if (state.resumed && input['type'] === 'artifact_read') {
        void replyArtifact(runner, next, input);
        return;
      }
      dispatch(input, next, state, runner, receiveFile, sendReports, approvals,
        retainedCall);
    } catch {
      next.close(1008, 'Invalid bridge message');
    }
  };
}

/** Create a handler for authenticated WebSocket upgrades. */
function installConnectionHandler(
  accepted: WeakMap<IncomingMessage, { value: string; expiresAt: number }>,
  state: BridgeSocketState,
  driver: TurnDriver,
  runner: TurnRunnerPort,
  sendReports: (since: unknown) => void,
  approvals: ReturnType<typeof approvalHolds> | undefined,
) {
  /** Attach the accepted socket and enforce its original credential expiry. */
  return function handleConnection(next: WebSocket, request: IncomingMessage) {
    const credential = accepted.get(request);
    if (!credential || credential.expiresAt <= Date.now()) {
      next.terminate();
      return;
    }
    driver.authenticated?.(credential.value);
    installHandlers(next, credential.expiresAt, state, driver, runner, sendReports, approvals);
  };
}

/** Accept one Server connection and coordinate replay with the report journal. */
export function bridgeSocket(
  server: Server,
  driver: TurnDriver,
  state: BridgeSocketState,
  runner: TurnRunnerPort,
  reportCount: () => number,
  replayReports: (since: number, send: (report: BridgeReport) => void) => void,
  approvals?: ReturnType<typeof approvalHolds>,
) {
  const pending = new Map<number, BridgeReport>();
  const inFlight = new Map<number, { bytes: number; report: BridgeReport }>();
  let inFlightBytes = 0;

  /** Send queued reports in order while leaving room for stop commands. */
  function flushReports() {
    const socket = state.socket;
    if (!state.resumed || !socket || socket.readyState !== socket.OPEN) return;
    // Leave room below the server's 64-report limit so Stop can share this connection.
    for (const [sequence, report] of pending) {
      if (inFlight.size >= 32) return;
      if (socket.bufferedAmount > 1_048_576) {
        socket.close(1013);
        return;
      }
      const frame = JSON.stringify(wireReport(report));
      const bytes = Buffer.byteLength(frame);
      if (inFlightBytes + bytes > 524_288 && inFlight.size > 0) return;
      pending.delete(sequence);
      inFlight.set(sequence, { bytes, report });
      inFlightBytes += bytes;
      socket.send(frame);
    }
  }

  /** Queue one report for delivery on the resumed connection. */
  function send(report: BridgeReport) {
    if (!state.resumed || inFlight.has(report.sequence)) return;
    pending.set(report.sequence, report);
    flushReports();
  }

  /** Advance delivery only after checking the acknowledgement and its sequence. */
  function acknowledge(sequence: unknown, value?: Record<string, unknown>) {
    runner.acknowledge(sequence, value);
    if (typeof sequence !== 'number') return;
    const sent = inFlight.get(sequence);
    inFlightBytes -= sent?.bytes ?? 0;
    inFlight.delete(sequence);
    flushReports();
    if (value?.['retryable'] === true && sent) {
      // Keep the report and its waiting turn while the server recovers.
      const report = sent.report;
      /** Resend the retained report when Server is ready again. */
      function retry() { send(report); }
      setTimeout(retry, 1000);
    }
  }

  const pacedRunner: TurnRunnerPort = {
    gate: runner.gate,
    ...(runner.readArtifact ? { readArtifact: runner.readArtifact.bind(runner) } : {}),
    stopBridge: runner.stopBridge.bind(runner),
    start: runner.start.bind(runner),
    ...(runner.loadRecall ? { loadRecall: runner.loadRecall.bind(runner) } : {}),
    prepareRoutine: runner.prepareRoutine.bind(runner),
    interrupt: runner.interrupt.bind(runner),
    connectionLost: runner.connectionLost.bind(runner),
    acknowledge,
  };

  /** Resume journal replay from the position acknowledged by Server. */
  function resume(since: unknown) {
    if (typeof since !== 'number' || !Number.isSafeInteger(since) || since < 0
      || since > reportCount()) {
      throw new Error('Sequence gap');
    }
    pending.clear();
    inFlight.clear();
    inFlightBytes = 0;
    state.resumed = true;
    replayReports(since, send);
  }

  // Keep the expiry checked at authentication, even if rotation happens during the upgrade.
  const accepted = new WeakMap<IncomingMessage, { value: string; expiresAt: number }>();
  /** Check the credential once and retain the expiry for this connection. */
  function verifyClient(info: { req: IncomingMessage }) {
    const credential = verify(driver, info.req);
    if (!credential) return false;
    accepted.set(info.req, credential);
    return true;
  }

  const wss = new WebSocketServer({
    server,
    path: '/bridge',
    maxPayload: 128 * 1024,
    verifyClient,
  });
  const handleConnection = installConnectionHandler(accepted, state, driver, pacedRunner,
    resume, approvals);
  /** Tell Server which protocol features this bridge understands. */
  function advertiseSupport(headers: string[]) {
    if (approvals) headers.push('x-opencrane-approval-waiting: true');
  }
  wss.on('headers', advertiseSupport);
  wss.on('connection', handleConnection);

  /** Close the active connection and stop accepting upgrades. */
  function close() {
    state.resumed = false;
    runner.connectionLost();
    /** Wait for the WebSocket listener to finish closing. */
    function closeWebSocketServer(resolve: () => void) {
      for (const client of wss.clients) {
        client.terminate();
      }
      /** Release the caller after the listener closes. */
      function resolveClosed() {
        resolve();
      }
      wss.close(resolveClosed);
    }
    return new Promise<void>(closeWebSocketServer);
  }

  return { send, close };
}
