/** @file Check that Computer credentials rotate without exposing the live bridge or saved pass. */

import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { until } from '@opencrane/authz/testing';
import { reportSchema } from '@opencrane/conversations/computer-report/schema';
import type { ComputerReport } from '@opencrane/conversations/computer-report/types';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { uploadComputer } from '../../../tests/fixtures/computer/src/upload-computer.ts';

const turnTimeoutMs = 30_000;
const tokenLifetimeMs = 60_000;
const testTimeoutMs = 60_000;
const shortLifetimeSeconds = 2;
const credentialPath = '/run/executor/credentials/computer.json';
const credentialUsers = [1000, 1001, 1002, 1003];
const privateUser = 1003;
const probeResult = z.boolean();

/** Validate the fields that are read back after the installer saves a credential. */
const savedCredential = z.object({
  digest: z.string(),
  expiresAt: z.number(),
  verifier: z.optional(z.record(z.string(), z.string())),
  issuer: z.optional(z.string()),
  silo: z.optional(z.string()),
  computer: z.optional(z.string()),
  assistant: z.optional(z.string()),
  generation: z.optional(z.number()),
  podUid: z.optional(z.string()),
});

/** Keep the example frames independent of the implementation that reads them. */
const BridgeFrame = {
  /** Acknowledge one report on the rotated connection. */
  Acknowledge: 'ack',
  /** Ask for reports after the saved sequence. */
  Resume: 'resume',
  /** Start the test turn. */
  Turn: 'turn',
  /** Check the exact successful reply sent by the Computer. */
  Completed: 'agent.turn_completed',
  /** Stop waiting when the Computer reports failure. */
  Failed: 'agent.turn_failed',
} as const;

/** Retain both arguments delivered when the server refuses the WebSocket upgrade. */
function refusedUpgrade(socket: WebSocket)
{
  type Handshake = [request: ClientRequest, response: IncomingMessage];
  const waiting = Promise.withResolvers<Handshake>();

  /** Return the original arguments so the test still checks the actual event length. */
  function capture(...handshake: Handshake)
  {
    socket.off('error', waiting.reject);
    waiting.resolve(handshake);
  }

  socket.once('error', waiting.reject);
  socket.once('unexpected-response', capture);
  return waiting.promise;
}

/** The pending connection promise checks errors during an intentionally refused upgrade. */
function ignoresError()
{
  // A deliberate disconnect can also emit an error after the assertion.
}

/** Check that the selected credential opens a working bridge. */
async function connect(url: string, value: string)
{
  const options = { headers: { 'x-bridge-token': value } };
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/bridge`, options);
  socket.on('error', ignoresError);
  await once(socket, 'open');
  return socket;
}

/** Keep the original connection alive when an untrusted replacement is refused. */
async function refusesReplacement()
{
  const computer = await uploadComputer();
  const live = await connect(computer.url, computer.credential.value);
  try {
    const replacement = {
      value: 'forged-computer', id: 'forged', expiresAt: Date.now() + tokenLifetimeMs,
    };
    const body = JSON.stringify(replacement);
    const attempts = ['', 'wrong-computer', 'expired-computer', computer.credential.value];
    for (const proof of attempts) {
      const options = { method: 'POST', headers: { 'x-bridge-token': proof }, body };
      const response = await fetch(`${computer.url}/credentials`, options);
      const accepted = expect(response.ok, 'public replacement must be refused');
      accepted.toBe(false);
      const responseBody = expect(await response.text());
      responseBody.not.toContain(replacement.value);
    }
    for (const uid of credentialUsers) {
      const code = `process.setgroups([]); process.setgid(${uid}); process.setuid(${uid});
        const response = await fetch('http://127.0.0.1:8081/credentials', {
          method: 'POST', headers: { 'x-bridge-token': ${JSON.stringify(computer.credential.value)} },
          body: ${JSON.stringify(body)} });
        console.log(response.status);`;
      const status = await computer.exec('node', '--input-type=module', '-e', code);
      const localStatus = expect(Number(status));
      localStatus.toBe(404);
    }
    const forgedOptions = { headers: { 'x-bridge-token': replacement.value } };
    const forged = new WebSocket(`${computer.url.replace('http:', 'ws:')}/bridge`, forgedOptions);
    forged.on('error', ignoresError);
    try {
      const response = await refusedUpgrade(forged);
      const upgrade = expect(response);
      upgrade.toHaveLength(2);
      live.ping();
      await once(live, 'pong');
      const connection = expect(live.readyState);
      connection.toBe(WebSocket.OPEN);
    } finally {
      forged.terminate();
    }
    const next = await connect(computer.url, computer.credential.value);
    next.terminate();
  } finally {
    live.terminate();
    await computer.close();
  }
}

it('refuses credential replacement by local users and keeps the live server connected',
  refusesReplacement, testTimeoutMs);

/** Check the stored verifier after rejected updates and expiry changes. */
async function protectsStoredCredential()
{
  const computer = await uploadComputer(false);
  const path = credentialPath;
  try {
    for (const uid of credentialUsers) {
      const install = expect(computer.install(computer.credential, uid));
      await install.rejects.toThrow();
    }
    const options = { method: 'POST', body: JSON.stringify(computer.credential) };
    const unauthenticated = await fetch(`${computer.url}/credentials`, options);
    const publicStatus = expect(unauthenticated.status);
    publicStatus.toBe(404);
    await computer.install(computer.credential);
    const original = await computer.read(path);
    const contents = expect(original);
    contents.not.toContain(computer.credential.value);
    const stored = savedCredential.parse(JSON.parse(original));
    const identity = expect(stored);
    identity.toMatchObject({
      verifier: computer.credential.verifier, issuer: 'fixture', silo: 'test',
      computer: 'computer', assistant: 'assistant', generation: 1, podUid: 'fixture',
    });
    const permissions = expect(await computer.exec('stat', '-c', '%u:%g:%a', path));
    permissions.toBe('0:1000:440');
    const readAsCodex = `process.setgroups([]); process.setgid(1000); process.setuid(1000);
      process.stdout.write(require('fs').readFileSync('${path}', 'utf8'));`;
    const readBack = expect(await computer.exec('node', '-e', readAsCodex));
    readBack.toBe(original);
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const wrongCurve = generateKeyPairSync('ec', { namedCurve: 'P-384' });
    const invalidKeys = [
      computer.privateVerifier,
      other.publicKey.export({ format: 'jwk' }),
      wrongCurve.publicKey.export({ format: 'jwk' }),
    ];
    for (const verifier of invalidKeys) {
      const altered = { ...computer.credential, verifier };
      const install = expect(computer.install(altered));
      await install.rejects.toThrow('Test credential refused');
      const retained = expect(await computer.read(path));
      retained.toBe(original);
    }
    for (const uid of credentialUsers) {
      const install = expect(computer.install(computer.credential, uid));
      await install.rejects.toThrow();
      const code = `const fs = require('fs');
        process.setgroups([]); process.setgid(${uid}); process.setuid(${uid});
        function write() { fs.writeFileSync('${path}', '{}'); }
        function rename() { fs.renameSync('${path}', '${path}.old'); }
        for (const action of [write, rename]) {
          require('assert').throws(action, { code: 'EACCES' });
        }`;
      await computer.exec('node', '-e', code);
      const retained = expect(await computer.read(path));
      retained.toBe(original);
    }
    const expiries = [Date.now() - 1, Date.now() + 601_000,
      computer.credential.expiresAt + 1000];
    for (const expiresAt of expiries) {
      const altered = { ...computer.credential, expiresAt };
      const install = expect(computer.install(altered));
      await install.rejects.toThrow();
      const retained = expect(await computer.read(path));
      retained.toBe(original);
    }
  } finally {
    await computer.close();
  }
}
it('keeps the root-owned verifier unchanged after UID and expiry attacks',
  protectsStoredCredential, testTimeoutMs);

/** Complete a turn after rotation and recover from a short-lived pass. */
async function rotatesWithStubProvider()
{
  const computer = await uploadComputer();
  let socket = await connect(computer.url, computer.credential.value);
  try {
    const replacement = await computer.issue();
    await computer.install(replacement);
    // Use a different fixture pass even when both issues happen in the same second.
    if (replacement.value === computer.credential.value)
      throw new Error('Repeated fixture');
    const previous = expect(connect(computer.url, computer.credential.value));
    await previous.rejects.toThrow();
    socket.ping();
    await once(socket, 'pong');
    socket.terminate();
    socket = await connect(computer.url, replacement.value);
    const reports: ComputerReport[] = [];

    /** Check each report before acknowledging its sequence on the bridge. */
    function acknowledge(bytes: Buffer)
    {
      const report = reportSchema.parse(JSON.parse(bytes.toString()));
      reports.push(report);
      const acknowledgement = { type: BridgeFrame.Acknowledge, sequence: report.sequence,
        token: 'fixture-turn', expiresAt: Date.now() + tokenLifetimeMs };
      socket.send(JSON.stringify(acknowledgement));
    }
    socket.on('message', acknowledge);
    const resume = { type: BridgeFrame.Resume, since: 0 };
    const turn = { type: BridgeFrame.Turn, id: 'rotation', conversationId: 'conversation',
      assistantId: 'assistant', text: 'Reply with the fixture.',
      token: 'fixture-turn', expiresAt: Date.now() + tokenLifetimeMs };
    socket.send(JSON.stringify(resume));
    socket.send(JSON.stringify(turn));

    /** Finish the wait on either terminal state and let the caller check success. */
    function completed()
    {
      return reports.some(isTerminal);
    }

    /** Recognise the two possible outcomes of this turn. */
    function isTerminal(report: ComputerReport)
    {
      return report.type === BridgeFrame.Completed || report.type === BridgeFrame.Failed;
    }
    await until(completed, turnTimeoutMs);
    const terminal = reports.find(isTerminal);
    const outcome = expect(terminal?.type);
    outcome.toBe(BridgeFrame.Completed);
    const requests = expect(await computer.requests());
    requests.toContain('Reply with the fixture.');
    const short = await computer.issue(undefined, shortLifetimeSeconds);
    await computer.install(short);
    socket.terminate();
    socket = await connect(computer.url, short.value);
    await once(socket, 'close');
    const expired = expect(connect(computer.url, short.value));
    await expired.rejects.toThrow();
    const replayed = expect(computer.install(short));
    await replayed.rejects.toThrow();
    // Recover through the same trusted delivery path after the old pass expires.
    await computer.install(replacement);
    socket = await connect(computer.url, replacement.value);
  } finally {
    socket.terminate();
    await computer.close();
  }
}
it('rotates the bridge pass and completes a turn with the stub provider',
  rotatesWithStubProvider, testTimeoutMs);

const inspectorCases = [
  { name: 'bridge and proxy', path: '/app/src/bridge.ts', uid: 1000, nodeOptions: '' },
  { name: 'desktop helper', path: '/app/src/desktop.ts', uid: 1002, nodeOptions: '' },
  { name: 'memory-free Codex wrapper', path: '/usr/local/bin/codex', uid: 1000,
    nodeOptions: '' },
  { name: 'private Codex wrapper', path: '/usr/local/bin/codex', uid: 1003,
    nodeOptions: '' },
  { name: 'inherited inspector options', path: '/app/src/bridge.ts', uid: 1000,
    nodeOptions: '--inspect=0.0.0.0:9229' },
];

/** Keep the debug port closed and the authorised connection responsive. */
async function refusesInspector(testCase: typeof inspectorCases[number])
{
  const computer = await uploadComputer(true, testCase.nodeOptions);
  const live = await connect(computer.url, computer.credential.value);
  try {
    if (testCase.uid === privateUser) {
      const resume = { type: BridgeFrame.Resume, since: 0 };
      live.send(JSON.stringify(resume));
      const turn = { type: BridgeFrame.Turn, id: 'inspector', conversationId: 'inspector',
        assistantId: 'assistant', executionMode: TurnExecutionMode.Restricted, text: 'fixture',
        token: 'pending', expiresAt: Date.now() + tokenLifetimeMs };
      live.send(JSON.stringify(turn));
    }
    // Signal from the same user as the service, without CAP_KILL or root access.
    const probe = String.raw`
import json, os, pathlib, signal, socket, time
expected = b'${testCase.path}'
processes = []
deadline = time.monotonic() + 5
while not processes and time.monotonic() < deadline:
    for entry in pathlib.Path('/proc').iterdir():
        if not entry.name.isdigit():
            continue
        try:
            arguments = (entry / 'cmdline').read_bytes().split(b'\x00')
            owner = entry.stat().st_uid
        except FileNotFoundError:
            continue
        if expected in arguments and owner == ${testCase.uid}:
            processes.append(int(entry.name))
    time.sleep(0.02)
assert len(processes) == 1, processes
pid = processes[0]
arguments = pathlib.Path(f'/proc/{pid}/cmdline').read_bytes().split(b'\x00')
assert b'--disable-sigusr1' in arguments
status = pathlib.Path(f'/proc/{pid}/status').read_text()
assert 'Uid:\t${testCase.uid}\t${testCase.uid}\t${testCase.uid}\t${testCase.uid}' in status
os.setgroups([])
os.setgid(${testCase.uid})
os.setuid(${testCase.uid})
assert os.getuid() == ${testCase.uid}
if expected == b'/app/src/bridge.ts':
    try:
        environment = pathlib.Path(f'/proc/{pid}/environ').read_bytes().split(b'\x00')
    except PermissionError:
        environment = []  # A protected bridge denies this read.
    assert not any(value.startswith(b'NODE_OPTIONS=') for value in environment)
os.kill(pid, signal.SIGUSR1)
opened = False
deadline = time.monotonic() + 1
while time.monotonic() < deadline:
    try:
        with socket.create_connection(('127.0.0.1', 9229), timeout=0.1):
            opened = True
    except ConnectionRefusedError:
        pass
    time.sleep(0.02)
os.kill(pid, 0)
print(json.dumps(opened))
`;
    const result = await computer.exec('python3', '-c', probe);
    const inspected = probeResult.parse(JSON.parse(result));
    const opened = expect.soft(inspected, 'no inspector port after SIGUSR1');
    opened.toBe(false);
    const forged = expect(connect(computer.url, 'forged-computer'));
    await forged.rejects.toThrow();
    live.ping();
    await once(live, 'pong');
    const connection = expect(live.readyState);
    connection.toBe(WebSocket.OPEN);
  } finally {
    live.terminate();
    await computer.close();
  }
}

it.each(inspectorCases)('keeps $name unavailable to debugger attacks',
  refusesInspector, testTimeoutMs);

/** Allow older installations that saved no public key. */
async function acceptsLegacyCredential()
{
  const computer = await uploadComputer(false);
  try {
    const legacy = { ...computer.credential, verifier: undefined };
    await computer.install(legacy);
    const saved = await computer.read(credentialPath);
    const stored = savedCredential.parse(JSON.parse(saved));
    const identity = expect(stored);
    identity.not.toHaveProperty('verifier');
    const socket = await connect(computer.url, legacy.value);
    socket.terminate();
  } finally {
    await computer.close();
  }
}
it('keeps credential delivery working without a saved public key',
  acceptsLegacyCredential, testTimeoutMs);
