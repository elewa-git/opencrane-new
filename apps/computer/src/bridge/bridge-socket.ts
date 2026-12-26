/** @file Handle authenticated Server connections, turn requests and replayed Computer reports. */

import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import { BridgeFrame, fileFramePrefix } from './frames.ts';
import { parseTurn } from '../turns/input/turn-frame.ts';
import type { TurnDriver } from '../turns/driver/turn-driver.types.ts';
import { filePackets } from '../files/files.ts';
import {
  deliverFile, gateDispatch, interruptTurn, preparePrivate, readRetainedCall,
  replyArtifact, settleApprovalFrame,
} from './socket/receipts.ts';
import { reportDelivery } from './socket/replay.ts';
import type {
  AcceptedCredential, BridgeSocketOptions, SocketConnection, SocketRequest, TurnRunnerPort,
  UpgradeRequest,
} from './socket/connection.types.ts';

const maximumPayloadBytes = 128 * 1024;
const bridgePath = '/bridge';
const credentialHeader = 'x-bridge-token';
const missingCredential = '';
const approvalWaitingHeader = 'x-opencrane-approval-waiting: true';

/** Check the caller's credential before upgrading the connection. */
function verify(driver: TurnDriver, request: IncomingMessage)
{
  try {
    const credential = driver.credential();
    let expected: Buffer;
    const presented = String(request.headers[credentialHeader] ?? missingCredential);
    let actual = Buffer.from(presented);
    if ('digest' in credential) {
      expected = Buffer.from(credential.digest, 'hex');
      const hash = createHash('sha256');
      hash.update(actual);
      actual = hash.digest();
    } else {
      expected = Buffer.from(credential.value);
    }
    if (credential.expiresAt <= Date.now() || expected.length !== actual.length
      || !timingSafeEqual(expected, actual))
      return undefined;
    return { value: presented, expiresAt: credential.expiresAt };
  } catch {
    return undefined;
  }
}

/** Read a complete incoming message from the WebSocket payload. */
function parseMessage(bytes: Buffer | ArrayBuffer | Buffer[])
{
  let messageBytes: Buffer;
  if (Buffer.isBuffer(bytes)) {
    messageBytes = bytes;
  } else if (Array.isArray(bytes)) {
    messageBytes = Buffer.concat(bytes);
  } else {
    messageBytes = Buffer.from(bytes);
  }
  return jsonObject(JSON.parse(messageBytes.toString()));
}

/** Refuse delivery when no file receiver is installed. */
function receiveFileUnavailable()
{
  return Promise.reject(new Error('File receiver unavailable'));
}

/** Bind a file transfer receiver to this Computer's driver. */
function createFileReceiver(driver: TurnDriver)
{
  if (driver.file) {
    const receiveFile = driver.file.bind(driver);
    return filePackets(receiveFile);
  }
  return filePackets(receiveFileUnavailable);
}

/** Route an incoming command to its owning turn operation. */
function dispatch(input: JsonObject, request: SocketRequest)
{
  const { next, state, runner, receiveFile, sendReports, approvals, retainedCall } = request;
  const type = input['type'];
  if (gateDispatch(input, next, runner))
    return;
  if (type === BridgeFrame.Resume) {
    sendReports(input['since']);
    approvals?.resume(input['approvalWaiting'] === true);
    return;
  }
  if (settleApprovalFrame(input, state.resumed, approvals))
    return;
  if (readRetainedCall(input, next, state.resumed, retainedCall))
    return;
  if (type === BridgeFrame.Acknowledge) {
    runner.acknowledge(input['sequence'], input);
    return;
  }
  if (typeof type === 'string' && type.startsWith(fileFramePrefix) && state.resumed) {
    void deliverFile(next, receiveFile, input);
    return;
  }
  if (type === BridgeFrame.Turn && state.resumed) {
    void runner.start(parseTurn(input));
    return;
  }
  if (preparePrivate(input, runner, next, state.resumed))
    return;
  if (type === BridgeFrame.Stop && state.resumed) {
    void interruptTurn(input, runner, next);
    return;
  }
  throw new Error('Invalid message');
}

/** Associate close and message handlers with the current connection. */
function installHandlers(next: WebSocket, expiresAt: number, connection: SocketConnection)
{
  const { state, driver, runner } = connection;
  if (state.socket) {
    state.resumed = false;
    runner.connectionLost();
    state.socket.terminate();
  }
  state.socket = next;
  state.resumed = false;
  const receiveFile = createFileReceiver(driver);
  const closeExpired = closeForCredentialExpiry(next);
  const remainingMs = Math.max(1, expiresAt - Date.now());
  const expiry = setTimeout(closeExpired, remainingMs);
  /** Release turn state owned by a connection that closed. */
  function closed()
  {
    clearTimeout(expiry);
    if (state.socket !== next)
      return;
    delete state.socket;
    state.resumed = false;
    runner.connectionLost();
  }
  next.once('close', closed);
  const terminate = terminateSocket(next);
  next.on('error', terminate);
  /** Ask the driver whether the original approval is still retained. */
  function retainedCall(approvalId: string)
  {
    return driver.retainedCall?.(approvalId);
  }
  const request = { ...connection, next, receiveFile, retainedCall };
  const message = receiveMessage(request);
  next.on('message', message);
}

/** Build a deadline handler for the credential used during connection setup. */
function closeForCredentialExpiry(next: WebSocket)
{
  /** Close a connection whose authenticated credential has expired. */
  return function closeExpiredSocket()
  {
    next.close(4001, 'Credential expired');
  };
}

/** Provide a handler for an unrecoverable socket failure. */
function terminateSocket(next: WebSocket)
{
  /** Terminate the connection when a socket error prevents a clean close. */
  return function terminateOnSocketError()
  {
    next.terminate();
  };
}

/** Build the message handler for this authenticated connection. */
function receiveMessage(request: SocketRequest)
{
  const { next, state, runner } = request;
  /** Parse an incoming frame and dispatch it to the current session. */
  return function handleMessage(bytes: Buffer | ArrayBuffer | Buffer[])
  {
    try {
      if (state.socket !== next) {
        return;
      }
      const input = parseMessage(bytes);
      if (state.resumed && input['type'] === BridgeFrame.ReadArtifact) {
        void replyArtifact(runner, next, input);
        return;
      }
      dispatch(input, request);
    } catch {
      next.close(1008, 'Invalid bridge message');
    }
  };
}

/** Create a handler for authenticated WebSocket upgrades. */
function installConnectionHandler(
  accepted: WeakMap<IncomingMessage, AcceptedCredential>,
  connection: SocketConnection,
)
{
  /** Attach the accepted socket and enforce its original credential expiry. */
  return function handleConnection(next: WebSocket, request: IncomingMessage)
  {
    const credential = accepted.get(request);
    if (!credential || credential.expiresAt <= Date.now()) {
      next.terminate();
      return;
    }
    connection.driver.authenticated?.(credential.value);
    installHandlers(next, credential.expiresAt, connection);
  };
}

/** Accept one Server connection and coordinate replay with the report journal. */
export function bridgeSocket(server: Server, options: BridgeSocketOptions)
{
  const { driver, state, runner, approvals } = options;
  const { send, acknowledge, resume } = reportDelivery(options);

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

  // Keep the expiry checked at authentication, even if rotation happens during the upgrade.
  const accepted = new WeakMap<IncomingMessage, AcceptedCredential>();
  /** Check the credential once and retain the expiry for this connection. */
  function verifyClient(info: UpgradeRequest)
  {
    const credential = verify(driver, info.req);
    if (!credential)
      return false;
    accepted.set(info.req, credential);
    return true;
  }

  const config = { server, path: bridgePath, maxPayload: maximumPayloadBytes, verifyClient };
  const wss = new WebSocketServer(config);
  const connection = { state, driver, runner: pacedRunner, sendReports: resume, approvals };
  const handleConnection = installConnectionHandler(accepted, connection);
  /** Tell Server which protocol features this bridge understands. */
  function advertiseSupport(headers: string[])
  {
    if (approvals)
      headers.push(approvalWaitingHeader);
  }
  wss.on('headers', advertiseSupport);
  wss.on('connection', handleConnection);

  /** Close the active connection and stop accepting upgrades. */
  function close()
  {
    state.resumed = false;
    runner.connectionLost();
    /** Wait for the WebSocket listener to finish closing. */
    function closeWebSocketServer(resolve: () => void)
    {
      for (const client of wss.clients) {
        client.terminate();
      }
      /** Release the caller after the listener closes. */
      function resolveClosed()
      {
        resolve();
      }
      wss.close(resolveClosed);
    }
    return new Promise<void>(closeWebSocketServer);
  }

  return { send, close };
}
