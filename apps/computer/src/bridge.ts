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
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { codexConnection } from './codex/codex-connection.ts';
import { computerSessionInstructions, fallbackModel, memoryFreeConfig, memoryFreeEnvironments }
  from './codex/codex-config.ts';
import { writeSessionSoul } from './codex/assistant-brief.ts';
import { sha256Hex } from '@opencrane/events-digest';
import type { Turn } from './turns/input/turn-frame.types.ts';
import { bridgeChannel } from './bridge/channel.ts';
import { proxy } from './gateway/proxy.ts';
import {
  proxyControl, ProxyControlPath, proxyControlSocket, proxyGrants,
} from './gateway/proxy-control.ts';
import { json } from './codex/http.ts';
import { jsonObject, parseJson } from './json/message.ts';
import type { JsonObject } from './json/message.types.ts';
import type { GateIdentity } from './bridge/socket/gate-authority.types.ts';
import { startBridgeProtection, startProxyProtection } from './supervisor/service-protection.ts';

const fallbackError = 'Error';
const localGateway = 'http://127.0.0.1:3000';
const gatewayProtocol = 'http:';
const gatewayRoot = '/';
const codexSocket = '/run/codex/app.sock';
const healthPath = '/health';
const desktopTimeoutMs = 500;
const desktopPort = 6901;
const healthPort = 8081;
const bridgeReady = 'ready';

/** Stop on unhandled errors and report only a checked error name. */
function stopped<Failure>(error: Failure)
{
  const name = error instanceof Error ? error.name : fallbackError;
  const safeName = /^[A-Za-z][A-Za-z0-9]{0,60}$/u.test(name) ? name : fallbackError;
  process.stderr.write(`Bridge stopped: ${safeName}\n`);
  process.exit(1);
}
process.on('uncaughtException', stopped);
process.on('unhandledRejection', stopped);
process.umask(0o077);
await startBridgeProtection();
const gateway = new URL(process.env['GATEWAY'] ?? localGateway);
if (gateway.protocol !== gatewayProtocol || gateway.username || gateway.password || gateway.pathname !== gatewayRoot)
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
const model = process.env['MODEL'] ?? fallbackModel;
const configuration = memoryFreeConfig(model);
writeFileSync('/home/codex/.codex/config.toml', configuration);
const codexArgs = ['--disable-sigusr1', '/usr/local/bin/codex', 'app-server', '--stdio'];
const codexEnvironment = {
  PATH: process.env['PATH'], HOME: '/home/codex', CODEX_HOME: '/home/codex/.codex',
  PROXY_CALLER_TOKEN: caller,
};
const codexOptions = {
  cwd: '/workspace', env: codexEnvironment, stdio: ['pipe', 'pipe', 'inherit'] as ['pipe', 'pipe', 'inherit'],
};
const child = spawn('/usr/local/bin/node', codexArgs, codexOptions);

/** Have the supervisor replace this bridge if its persistent process becomes unavailable. */
function lostProcess(): never
{
  process.exit(1);
}

/** Forward shutdown to the Codex process so it can release its resources. */
function terminate()
{
  child.kill('SIGTERM');
}

child.on('error', lostProcess);
child.on('exit', lostProcess);
child.stdin.on('error', lostProcess);
process.on('SIGTERM', terminate);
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

/** Keep a single local connection to Codex without closing its input on disconnect. */
function attachClient(socket: Socket)
{
  if (client) {
    socket.destroy();
    return;
  }
  client = socket;
  const options = { end: false };
  socket.pipe(child.stdin, options);

  /** Continue reading output after the client drains its socket buffer. */
  function resumeOutput()
  {
    child.stdout.resume();
  }

  /** Discard a broken client connection. */
  function disconnect()
  {
    socket.destroy();
  }

  /** Allow a replacement client to connect to the same process. */
  function release()
  {
    client = undefined;
    resumeOutput();
  }

  socket.on('drain', resumeOutput);
  socket.on('error', disconnect);
  socket.on('close', release);
}

/** Allow only the bridge user to attach a client to Codex. */
function secureSocket()
{
  chmodSync(codexSocket, 0o600);
}

const localServer = netServer(attachClient);
localServer.listen(codexSocket, secureSocket);

/** Report readiness only after the desktop is reachable and Codex has initialised. */
function checkHealth(req: IncomingMessage, res: ServerResponse)
{
  if (req.url !== healthPath || req.method !== 'GET') {
    const refusal = { error: 'path' };
    json(res, refusal, 404);
    return;
  }

  const desktop = connect(desktopPort, '127.0.0.1');
  let answered = false;

  /** Send one answer even if socket closure and the deadline arrive together. */
  function reply(ready: boolean)
  {
    if (answered)
      return;

    answered = true;
    desktop.destroy();
    if (ready && !reported) {
      reported = true;
      const started = { report: bridgeReady, bridge: bridgeReady, codexUid: 1000 };
      process.stdout.write(JSON.stringify(started) + '\n');
    }
    const status = ready ? 200 : 503;
    const message = { ready, bridge: bridgeReady };
    json(res, message, status);
  }

  /** Refuse readiness if the desktop fails or does not answer in time. */
  function unavailable()
  {
    reply(false);
  }

  /** Read the latest Codex state at the moment the desktop answers. */
  function connected()
  {
    reply(initialised);
  }

  desktop.setTimeout(desktopTimeoutMs, unavailable);
  desktop.on('error', unavailable);
  desktop.on('connect', connected);
}

const server = createServer(checkHealth);
server.listen(healthPort, '0.0.0.0');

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
  catalogue(input)
  {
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
