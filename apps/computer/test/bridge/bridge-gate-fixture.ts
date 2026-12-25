import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { requireBridgeGateAuthority } from '../../src/bridge/bridge-gate-authority.ts';
import { bridgeChannel } from '../../src/bridge/channel.ts';
import { jsonObject, parseJson } from '../../src/json/message.ts';
import type { ToolCatalogue } from '../../src/turns/threads/thread-loads.types.ts';
import type { JsonObject, JsonValue } from '../../src/json/message.types.ts';
import type { PrivateSession } from '../../src/turns/threads/routine-threads.types.ts';
import type { TurnDriver } from '../../src/turns/driver/turn-driver.types.ts';
import { flushBridge } from '../support/bridge-socket.ts';
import { SessionExample } from '../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { memoryFreeExecution } from '../support/bridge-examples.ts';

const threadName = z.string();
const frameSchema = z.looseObject({
  /** Codex thread named by the bridge. Messages about the whole connection omit it. */
  threadId: threadName.optional(),
});

/** Keep the checked thread name with the other fields received from the bridge. */
type ReceivedFrame = JsonObject & Pick<z.output<typeof frameSchema>, 'threadId'>;

/** Reject a frame with an invalid thread before a test compares its fields. */
function receivedFrame(bytes: Buffer): ReceivedFrame
{
  const frame = jsonObject(parseJson(bytes.toString()));
  const { threadId } = frameSchema.parse(frame);
  return threadId === undefined ? frame : { ...frame, threadId };
}

const noThread = '';
const privateEncoding = 'pkcs8';
const publicEncoding = 'spki';

/** Exercise a real bridge with controlled replies, grants and private process lifetimes. */
export async function fixture(savedKey = true, privateLifetime?: Promise<void>,
  openPrivateSession?: () => Promise<PrivateSession>)
{
  const directory = mkdtempSync(`${tmpdir()}/bridge-gate-`);
  const keys = generateKeyPairSync('ec', { namedCurve: 'P-256',
    privateKeyEncoding: { type: privateEncoding, format: 'pem' },
    publicKeyEncoding: { type: publicEncoding, format: 'pem' } });
  const keyPath = `${directory}/issuer.pem`;
  writeFileSync(keyPath, keys.privateKey);
  const issuer = await tokenIssuer({ privateKeyPath: keyPath, issuer: 'fixture' });
  const gateIdentity = savedKey ? { verifier: issuer.jwks.keys[0],
    issuer: 'fixture', silo: 'test', computer: 'computer', assistant: 'assistant',
    generation: 1, podUid: 'pod' } : undefined;
  const binding = { silo: 'test', computer: 'computer', assistant: 'assistant',
    generation: 1, podUid: 'pod', takeoverId: 'takeover',
    affectedTurnIds: ['first', 'second'] };
  /** Check a Server message against the same identity used by the running Computer. */
  function verifyGate(gate: JsonValue | undefined)
  {
    return requireBridgeGateAuthority(gate, gateIdentity);
  }

  async function signedGate(changes: Partial<typeof binding> = {})
  {
    const issued = await issuer.takeoverGate({ ...binding, ...changes });
    return { type: BridgeExample.Gate, gate: issued.value };
  }
  const server = createServer();
  const calls: string[] = [];
  const loaded = new Set<string>();
  const catalogues = new Set<string>();
  const grants = new Set<string>();
  const frames: ReceivedFrame[] = [];
  let threads = 0;
  let acknowledge = true;
  function noPrivateSession()
  {
    // A persistent thread has no isolated process to release.
  }
  let privateExit = noPrivateSession;
  function rpc(method: string, params: JsonObject)
  {
    const threadId = typeof params['threadId'] === 'string' ? params['threadId'] : noThread;
    calls.push(`${method}:${threadId}`);
    if (method === SessionExample.StartThread) {
      const id = `thread-${++threads}`;
      loaded.add(id);
      return Promise.resolve({ thread: { id, ephemeral: true, path: null } });
    }
    if (method === SessionExample.ReleaseThread)
      loaded.delete(threadId);
    if (method === SessionExample.LoadedThreads)
      return Promise.resolve({ data: [...loaded] });
    return Promise.resolve({ turn: { id: `codex-${threadId}` } });
  }
  function grant(thread: string, _conversation: string, token: string)
  {
    if (token)
      grants.add(thread);
    else
      grants.delete(thread);
    return Promise.resolve();
  }
  function catalogue(input: ToolCatalogue)
  {
    catalogues.add(input.loadKey);
    return Promise.resolve();
  }
  function dropCatalogue(key: string)
  {
    catalogues.delete(key);
    return Promise.resolve();
  }
  function credential()
  {
    return { value: 'test', expiresAt: Date.now() + 120_000,
    gateIdentity };
  }
  function privateSession()
  {
    const lifetime = Promise.withResolvers<void>();
    privateExit = lifetime.resolve;
    return Promise.resolve({ rpc, close: lifetime.resolve,
      closed: privateLifetime ?? lifetime.promise,
      exited: privateLifetime ?? lifetime.promise });
  }
  const driver: TurnDriver = { rpc, grant, catalogue, dropCatalogue, credential,
    privateSession: openPrivateSession ?? privateSession,
    journal: `${directory}/reports` };
  const channel = bridgeChannel(server, driver);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing port');
  const url = `ws://127.0.0.1:${address.port}/bridge`;
  async function connect(resume = true)
  {
    const socket = new WebSocket(url, { headers: { 'x-bridge-token': 'test' } });
    function receive(bytes: Buffer)
    {
      const frame = receivedFrame(bytes);
      frames.push(frame);
      if (acknowledge && frame['type'] === BridgeExample.Started) {
        const ack = { type: BridgeExample.Acknowledge, sequence: frame['sequence'], token: 'fresh',
          expiresAt: Date.now() + 60_000 };
        socket.send(JSON.stringify(ack));
      }
    }
    socket.on('message', receive);
    await once(socket, 'open');
    if (resume)
      socket.send(JSON.stringify({ type: BridgeExample.Resume, since: 0 }));
    return socket;
  }
  const socket = await connect();
  // Invalid frames are deliberate in the gate authority checks.
  function send<Frame extends object>(value: Frame)
  {
    socket.send(JSON.stringify(value));
  }
  function start(id: string, executionMode: string = memoryFreeExecution)
  {
    send({ type: BridgeExample.Turn, id, conversationId: id, assistantId: 'assistant', executionMode,
      text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 });
  }
  function finish(threadId: string)
  {
    channel.notification({ method: SessionExample.FinishTurn, params: { threadId,
      turn: { id: `codex-${threadId}`, status: SessionExample.Completed } } });
  }
  function receipt()
  {
    return frames.find(isReceipt);
  }
  function isReceipt(frame: JsonObject)
  {
    return frame['type'] === BridgeExample.Quiet;
  }
  function flush(current = socket)
  {
    return flushBridge(current);
  }
  async function close()
  {
    await channel.close();
    server.close();
    rmSync(directory, { recursive: true, force: true });
  }
  function pauseAcks()
  {
    acknowledge = false;
  }
  function exitPrivate()
  {
    privateExit();
  }
  return { driver, channel, issuer, keyPath, verifyGate, signedGate, exitPrivate,
    pauseAcks, calls, loaded, catalogues, grants, frames, socket, connect,
    send, start, finish, receipt, flush, close };
}
