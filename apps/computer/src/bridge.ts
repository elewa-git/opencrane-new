/** @file Connect the agent to Server and start the proxy for approved tool calls. */
import { checkedRpc } from './codex/notifications/request-reply.ts';
import { CodexHandshake } from './codex/notifications/requests.ts';
import { terminalInput } from './terminal/terminal-input.ts';
import { terminalMirror } from './terminal/output/terminal-mirror.ts';
import { TerminalOutputSource } from './terminal/output/history/terminal-snapshot.types.ts';
import { terminalPipe } from './terminal/output/terminal-pipe.ts';
import { openPrivateSession } from './private/private-session.ts';
import { launchLine } from './private/private-launch.ts';
import { artifactSnapshot, artifactList, readArtifact } from './files/artifacts.ts';
import { nativeRequests } from './turns/threads/native-requests.ts';
import { receiveFile } from './files/files.ts';
// Codex process supervision and the authenticated server event channel.
import { spawn } from 'node:child_process';
import { createServer as netServer, connect, Socket } from 'node:net';
import { createServer } from 'node:http';
import { writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { codexConnection } from './codex/codex-connection.ts';
import { computerSessionInstructions, memoryFreeConfig, memoryFreeEnvironments }
  from './codex/codex-config.ts';
import { writeSessionSoul } from './codex/assistant-brief.ts';
import { sha256Hex } from '@opencrane/events/digest';
import type { Turn } from './turns/input/turn-frame.types.ts';
import { bridgeChannel } from './bridge/channel.ts';
import { proxy } from './gateway/proxy.ts';
import {
  proxyControl, ProxyControlPath, proxyControlSocket, proxyGrants,
} from './gateway/proxy-control.ts';
import { json } from './codex/http.ts';
import { jsonObject, parseJson } from './json/message.ts';
import type { JsonObject } from './json/message.types.ts';
import type { GateIdentity } from './bridge/bridge-gate-authority.ts';
import { startBridgeProtection, startProxyProtection } from './supervisor/service-protection.ts';
/** Stop on unhandled errors and report only a checked error name. */
function stopped<Failure>(error: Failure)
{
  const name = error instanceof Error ? error.name : 'Error';
  const safeName = /^[A-Za-z][A-Za-z0-9]{0,60}$/u.test(name) ? name : 'Error';
  process.stderr.write(`Bridge stopped: ${safeName}\n`);
  process.exit(1);
}
process.on('uncaughtException', stopped);
process.on('unhandledRejection', stopped);
process.umask(0o077);
await startBridgeProtection();
const gateway = new URL(process.env['GATEWAY'] ?? 'http://127.0.0.1:3000');
if (gateway.protocol !== 'http:' || gateway.username || gateway.password || gateway.pathname !== '/')
  throw new Error('Invalid gateway');
/** Notify Server that a tool request is waiting for a decision. */
function waiting(thread: string, approvalId: string)
{
  return channel.approvalWaiting(thread, approvalId);
}
/** Ask Server to renew permission for the current thread. */
function renew(thread: string)
{
  return channel.renew(thread);
}
const approvalDriver = { waiting, renew };
const launchPipe = new Socket({ fd: 3 });
const launchKey = await launchLine(launchPipe);
launchPipe.destroy();
if (!/^[a-f0-9]{64}$/u.test(launchKey))
  throw new Error('Private launch unavailable');
/** Send an authenticated command to the local proxy. */
function control<Command extends Parameters<typeof proxyControl>[1]>(path: string, input: Command)
{
  return proxyControl(path, input, proxyControlSocket, launchKey);
}
const proxyOptions = { callerPath: '/home/codex/caller',
  controlSocket: proxyControlSocket, port: 8080, webDirectory: '/run/computer-web' };
const runtimeProxy = await proxy(gateway.origin, proxyOptions,
  process.env['PROXY_CALLER_TOKEN'], approvalDriver, launchKey);
await startProxyProtection(runtimeProxy.hasHeldPrivateCall);
const { caller } = runtimeProxy;
writeFileSync('/home/codex/.codex/environments.toml', memoryFreeEnvironments());
writeFileSync('/home/codex/.codex/config.toml', memoryFreeConfig(process.env['MODEL'] ?? 'stub-model'));
const codexArgs = ['--disable-sigusr1', '/usr/local/bin/codex', 'app-server', '--stdio'];
const codexEnvironment = {
  PATH: process.env['PATH'], HOME: '/home/codex', CODEX_HOME: '/home/codex/.codex',
  PROXY_CALLER_TOKEN: caller,
};
const codexOptions = {
  cwd: '/workspace', env: codexEnvironment, stdio: ['pipe', 'pipe', 'inherit'] as ['pipe', 'pipe', 'inherit'],
};
const child = spawn('/usr/local/bin/node', codexArgs, codexOptions);
child.on('error', () => process.exit(1)); child.on('exit', () => process.exit(1));
child.stdin.on('error', () => process.exit(1));
process.on('SIGTERM', () => child.kill('SIGTERM'));
let initialised = false;
let reported = false;
let client: Socket | undefined;
/** Answer native requests or forward ordinary events to the active conversation. */
function memoryFreeMessage<Frame extends object>(frame: Frame, line: string)
{
  const message = jsonObject(frame);
  if (answerNativeRequest(message))
    return;
  channel.notification(message);
  if (client)
    client.write(line + '\n');
}
/** Stop the bridge if Codex emits malformed output. */
function invalidMemoryFreeOutput()
{
  process.stderr.write('Codex output was not valid JSON\n');
  process.exit(1);
}
const persistent = codexConnection(child.stdin, child.stdout,
  { message: memoryFreeMessage, failed: invalidMemoryFreeOutput });
/** Report a native permission request to the active runner. */
function reportNativeRequest(notification: JsonObject)
{
  channel.notification(notification);
}
const answerNativeRequest = nativeRequests(persistent.respond, reportNativeRequest);
const initialiseParams = {
  clientInfo: { name: 'opencrane-computer', version: '1' },
  capabilities: { experimentalApi: true },
};
/** Prepare the persistent session before reporting the bridge ready. */
async function initialise()
{
  await persistent.rpc(CodexHandshake.Initialise, initialiseParams);
  persistent.notify(CodexHandshake.Ready, {});
  initialised = true;
}
const startingSession = initialise();
void startingSession.catch(invalidMemoryFreeOutput);

/** Read the current credential afresh so renewed values take effect on the next call. */
function readComputerCredential()
{
  const path = '/run/executor/credentials/computer.json';
  const contents = readFileSync(path, 'utf8');
  return jsonObject(parseJson(contents));
}

/** Request a dedicated child for a restricted turn. */
function privateSession()
{
  const saved = readComputerCredential();
  const options = { runtimeProxy, generation: Number(saved['generation']), launchKey,
    initialiseParams, notification: reportNativeRequest };
  return openPrivateSession(options);
}
/** Prepare Codex instructions from this turn and the approved identity. */
function sessionInstructions(turn: Turn)
{
  const session = sha256Hex(turn.conversationId);
  const path = writeSessionSoul(turn.approvedPersona, `/run/codex/briefs/${session}`);
  return computerSessionInstructions(turn, path);
}
// Keep the persistent Codex connection local to the computer and its image checks.
netServer(socket => {
  if (client) { socket.destroy(); return; }
  client = socket; socket.pipe(child.stdin, { end: false });
  socket.on('drain', () => child.stdout.resume());
  socket.on('error', () => socket.destroy());
  socket.on('close', () => { client = undefined; child.stdout.resume(); });
}).listen('/run/codex/app.sock', () => chmodSync('/run/codex/app.sock', 0o600));
const server = createServer((req, res) => {
  if (req.url !== '/health' || req.method !== 'GET') { json(res, { error: 'path' }, 404); return; }
  const desktop = connect(6901, '127.0.0.1');
  let answered = false;
  /** Reply to a health check and record when the bridge first becomes ready. */
  const reply = (ready: boolean) => {
    if (answered)
      return;
    answered = true; desktop.destroy();
    if (ready && !reported) {
      reported = true;
      process.stdout.write(JSON.stringify({ report: 'ready', bridge: 'ready', codexUid: 1000 }) + '\n');
    }
    json(res, { ready, bridge: 'ready' }, ready ? 200 : 503);
  };
  desktop.setTimeout(500, () => reply(false));
  desktop.on('error', () => reply(false));
  desktop.on('connect', () => reply(initialised));
}).listen(8081, '0.0.0.0');

let computerCredential = '';
/** Use the current authenticated credential for a proxy grant. */
function grantCredential()
{
  const saved = readComputerCredential();
  return { computer: computerCredential, computerId: saved['computer'],
    generation: saved['generation'] };
}
const grant = proxyGrants(control, grantCredential);
const terminalOutput = terminalPipe(4);
const terminal = terminalMirror(terminalOutput, TerminalOutputSource.Executor);
const channel = bridgeChannel(server, {
  terminalNotification: terminal.notification.bind(terminal),
  terminalEnd: terminal.end.bind(terminal),
  file: receiveFile,
  artifactSnapshot,
  artifactList,
  readArtifact,
  journal: '/home/agent/codex/bridge-reports.jsonl',
  /** Read the expected credential digest and installed identity before a connection. */
  credential()
  {
    const saved = readComputerCredential();
    if (typeof saved['digest'] !== 'string' || typeof saved['expiresAt'] !== 'number') {
      throw new Error('Missing credential');
    }
    let gateIdentity: GateIdentity | undefined;
    const verifier = saved['verifier'];
    const issuer = saved['issuer'];
    const silo = saved['silo'];
    const computer = saved['computer'];
    const assistant = saved['assistant'];
    const generation = saved['generation'];
    const podUid = saved['podUid'];
    if (verifier && typeof verifier === 'object' && !Array.isArray(verifier)
      && typeof issuer === 'string' && typeof silo === 'string'
      && typeof computer === 'string' && typeof assistant === 'string'
      && typeof generation === 'number' && Number.isSafeInteger(generation)
      && typeof podUid === 'string' && podUid === process.env['POD_UID']) {
      gateIdentity = { verifier, issuer, silo, computer,
        assistant, generation, podUid };
    }
    return { digest: saved['digest'], expiresAt: saved['expiresAt'], gateIdentity };
  },
  /** Retain the authenticated credential in memory for gateway calls. */
  authenticated(value)
  {
    // Retain the authenticated server's pass only in memory for gateway requests.
    computerCredential = value;
  },
  retainedCall: runtimeProxy.retainedCall,
  modelRefusal: runtimeProxy.modelRefusal,
  rpc: checkedRpc(persistent),
  instructions: sessionInstructions,
  privateSession,
  /** Register this turn's tool catalogue with the local proxy. */
  catalogue(loadKey, conversation, tools, thread, turnId, generations)
  {
    const input = { loadKey, conversation, tools, thread, turnId, ...generations };
    return control(ProxyControlPath.Catalogue, input);
  },
  /** Wait for the proxy to confirm discovery of the registered tools. */
  discovered(loadKey)
  {
    return control(ProxyControlPath.Ready, { loadKey });
  },
  /** Release a catalogue when the thread no longer needs it. */
  dropCatalogue(loadKey)
  {
    return control(ProxyControlPath.DropCatalogue, { loadKey });
  },
  grant,
}, runtimeProxy.approvals);

terminalInput(5, channel.notification);
