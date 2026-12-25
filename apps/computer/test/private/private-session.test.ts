/** @file Check private session capacity and termination during the Computer socket handshake. */

import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import { acceptPrivateLaunch } from '../../src/private/private-launch.ts';
import { openPrivateSession } from '../../src/private/private-session.ts';
import { proxy } from '../../src/gateway/proxy.ts';
import { record } from '../../src/codex/http.ts';
import { parseJson } from '../../src/json/message.ts';
import { restrictedExecution } from '../support/bridge-examples.ts';
import { waitForClose } from '../support/socket-close.ts';
import { fixture } from '../bridge/bridge-gate-fixture.ts';
import { opensPrivateSession } from '../support/sessions/private-connection.ts';

vi.mock('node:net', { spy: true });

type Computer = Awaited<ReturnType<typeof fixture>>;

const Cancellation = {
  Stop: 'Stop',
  Disconnect: 'disconnect',
  SocketClose: 'socket close',
} as const;
type Cancellation = typeof Cancellation[keyof typeof Cancellation];

const firstTurn = 'first';
const secondTurn = 'second';
const thirdTurn = 'third';
const heldTurns = [firstTurn, secondTurn];
const turnLifetimeMs = 60_000;
const nativeTurn = 'native-turn';
const privateExit = 'agent.private_exited';
const closedConversation = 'conversation_closed';
const unusedGateway = 'http://127.0.0.1:1';
const launchKeyLength = 64;
const launchKey = 'a'.repeat(launchKeyLength);

/** Hold selected sockets before connection to exercise cancellation during startup. */
async function pendingConnections(holdExit = false, pauseAcknowledgements = true,
  heldConnections = heldTurns.length)
{
  const directory = mkdtempSync(`${tmpdir()}/private-connect-`);
  const socketPath = `${directory}/native.sock`;
  const sockets: net.Socket[] = [];
  const nativeSockets: net.Socket[] = [];
  let nextThread = 0;
  async function nativeSession(socket: net.Socket)
  {
    await acceptPrivateLaunch(socket, launchKey);
    const lines = createInterface({ input: socket });
    function receive(line: string)
    {
      const message = record(parseJson(line));
      if (!message['id'])
        return;
      let result: JsonObject = {};
      if (message['method'] === SessionExample.StartThread) {
        const id = `native-${++nextThread}`;
        result = { thread: { id, ephemeral: true, path: null, environments: [] } };
      }
      if (message['method'] === SessionExample.StartTurn) {
        result = { turn: { id: nativeTurn } };
      }
      const response = { id: message['id'], result };
      socket.write(JSON.stringify(response) + '\n');
    }
    lines.on('line', receive);
    socket.resume();
  }
  function connected(socket: net.Socket)
  {
    nativeSockets.push(socket);
    function inputEnded()
    {
      if (!holdExit)
        socket.end();
    }
    socket.on('end', inputEnded);
    function failed()
    {
      socket.destroy();
    }
    const pending = nativeSession(socket);
    void pending.catch(failed);
  }
  const server = net.createServer({ allowHalfOpen: true }, connected);
  server.listen(socketPath);
  await once(server, 'listening');
  const options = { callerPath: `${directory}/caller`,
    controlSocket: `${directory}/control.sock`, port: 0 };
  const runtimeProxy = await proxy(unusedGateway, options);
  const nativeNet = await vi.importActual<typeof net>('node:net');
  const connect = nativeNet.connect;
  function connectPrivate(...args: Parameters<typeof net.connect>)
  {
    if (!opensPrivateSession(args[0]))
      return connect(...args);
    // Keep the selected connections pending until the test closes or cancels them.
    let socket: net.Socket;
    if (sockets.length < heldConnections)
      socket = new net.Socket({ allowHalfOpen: true });
    else
      socket = connect({ path: socketPath, allowHalfOpen: true });
    sockets.push(socket);
    return socket;
  }
  const connection = vi.spyOn(net, 'connect');
  connection.mockImplementation(connectPrivate);
  let computer: Computer;
  function notification(message: JsonObject)
  {
    computer.channel.notification(message);
  }
  function privateSession()
  {
    const sessionOptions = { runtimeProxy, generation: 1, launchKey,
      initialiseParams: {}, notification };
    return openPrivateSession(sessionOptions);
  }
  try {
    computer = await fixture(true, undefined, privateSession);
  } catch (error) {
    connection.mockRestore();
    await runtimeProxy.close();
    server.close();
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  if (pauseAcknowledgements)
    computer.pauseAcks();
  async function close()
  {
    connection.mockRestore();
    await computer.close();
    for (const socket of sockets)
      socket.destroy();
    for (const socket of nativeSockets)
      socket.destroy();
    await runtimeProxy.close();
    const closed = waitForClose(server);
    server.close();
    await closed;
    rmSync(directory, { recursive: true, force: true });
  }
  return { computer, sockets, nativeSockets, close };
}

/** Ask the active bridge to stop only the named conversation and turn. */
function stop(socket: WebSocket, turnId: string, conversationId: string)
{
  const frame = { type: BridgeExample.Stop, turnId, conversationId };
  socket.send(JSON.stringify(frame));
}

/** Cancel preparation and reconnect only when the test ends the bridge session. */
async function cancelConnections(test: Awaited<ReturnType<typeof pendingConnections>>,
  cause: Cancellation)
{
  const { computer, sockets } = test;
  if (cause === Cancellation.Disconnect) {
    const closed = waitForClose(computer.socket);
    computer.socket.terminate();
    await closed;
    return computer.connect();
  }
  if (cause === Cancellation.Stop) {
    for (const id of heldTurns)
      stop(computer.socket, id, id);
  }
  if (cause === Cancellation.SocketClose) {
    for (const socket of sockets)
      socket.destroy();
  }
  await computer.flush();
  return computer.socket;
}

/** Tie each replacement turn to its original conversation. */
function replacementId(conversationId: string)
{
  return `${conversationId}-replacement`;
}

/** Confirm cancellation ended exactly one turn, even if Stop arrived again. */
function expectOneFailure(computer: Computer, turnId: string)
{
  function ended(frame: JsonObject)
  {
    return frame['type'] === BridgeExample.Failed && frame['turnId'] === turnId;
  }
  const endedReports = expect(computer.frames.filter(ended));
  endedReports.toHaveLength(1);
}

/** Try a fresh turn after cancellation to check that the private slots are free. */
function startReplacement(socket: WebSocket, conversationId: string)
{
  const frame = { type: BridgeExample.Turn, id: replacementId(conversationId), conversationId,
    assistantId: 'assistant', executionMode: restrictedExecution, text: 'Hello',
    token: 'pending', expiresAt: Date.now() + turnLifetimeMs };
  socket.send(JSON.stringify(frame));
}

/** Match a report that the private turn started. */
function isStart(frame: JsonObject)
{
  return frame['type'] === BridgeExample.Started;
}

/** Verify each replacement owns its slot until its own Stop arrives. */
async function checksReleasedCapacity(computer: Computer, socket: WebSocket)
{
  startReplacement(socket, firstTurn);
  startReplacement(socket, secondTurn);
  function bothStarted()
  {
    const starts = computer.frames.filter(isStart);
    const startedCount = expect(starts);
    startedCount.toHaveLength(2);
    const firstConversation = expect(starts[0]?.['conversationId']);
    firstConversation.toBe(firstTurn);
    const secondConversation = expect(starts[1]?.['conversationId']);
    secondConversation.toBe(secondTurn);
  }
  await vi.waitFor(bothStarted);
  // Check repeated cancellation cannot free a slot owned by a replacement turn.
  stop(socket, firstTurn, firstTurn);
  stop(socket, secondTurn, secondTurn);
  startReplacement(socket, thirdTurn);
  await computer.flush(socket);
  bothStarted();
  for (const id of heldTurns)
    stop(socket, replacementId(id), id);
  function replacementsEnded()
  {
    for (const id of heldTurns)
      expectOneFailure(computer, replacementId(id));
  }
  await vi.waitFor(replacementsEnded);
}

/** Confirm no caller, approval or thread survives after the replacements finish. */
async function releasesCancelledConnections(cause: Cancellation)
{
  const test = await pendingConnections();
  const { computer, sockets } = test;
  try {
    computer.start(firstTurn, restrictedExecution);
    computer.start(secondTurn, restrictedExecution);
    function bothConnecting()
    {
      const connecting = expect(sockets);
      connecting.toHaveLength(2);
    }
    await vi.waitFor(bothConnecting);
    const socket = await cancelConnections(test, cause);
    function bothEnded()
    {
      for (const id of heldTurns)
        expectOneFailure(computer, id);
    }
    await vi.waitFor(bothEnded);
    await checksReleasedCapacity(computer, socket);
    const gate = await computer.signedGate();
    socket.send(JSON.stringify(gate));
    function quiet()
    {
      const expected = { type: BridgeExample.Quiet, preparingTurnIds: [], runningTurnIds: [],
        loadedThreadIds: [], heldApprovalIds: [] };
      const quietReceipt = expect(computer.receipt());
      quietReceipt.toMatchObject(expected);
    }
    await vi.waitFor(quiet);
  } finally {
    await test.close();
  }
}

it.each(Object.values(Cancellation))(
  'restores both private slots and bridge quiet after %s before connect',
  releasesCancelledConnections);

/** Require the supervisor to close its socket before the bridge reports an exit. */
async function waitsForSupervisorExit()
{
  const test = await pendingConnections(true, false, 0);
  try {
    const computer = test.computer;
    computer.start(firstTurn, restrictedExecution);
    function started()
    {
      const socketCount = expect(test.nativeSockets);
      socketCount.toHaveLength(1);
      const startedTurn = expect(computer.frames.some(isStart));
      startedTurn.toBe(true);
    }
    await vi.waitFor(started);
    const closeStop = { type: BridgeExample.Stop, turnId: firstTurn, conversationId: firstTurn,
      reason: closedConversation };
    computer.socket.send(JSON.stringify(closeStop));
    function inputEnded()
    {
      const endedInput = expect(test.nativeSockets[0]?.readableEnded);
      endedInput.toBe(true);
    }
    await vi.waitFor(inputEnded);
    function isExit(frame: JsonObject)
    {
      return frame['type'] === privateExit;
    }
    const heldExit = expect(computer.frames.filter(isExit));
    heldExit.toEqual([]);

    test.nativeSockets[0]!.end();
    function exited()
    {
      const supervisorExit = expect(computer.frames.filter(isExit));
      supervisorExit.toMatchObject([
        { conversationId: firstTurn, turnId: firstTurn },
      ]);
    }
    await vi.waitFor(exited);
  } finally {
    await test.close();
  }
}
it('waits for the supervisor side to end before reporting private exit', waitsForSupervisorExit);
