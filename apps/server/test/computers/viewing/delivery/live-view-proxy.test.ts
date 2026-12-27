/** @file Verify that both development proxies carry the viewer and ordinary WebSocket traffic. */

import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { PassThrough, Duplex } from 'node:stream';
import { promisify } from 'node:util';

import { assert, it } from 'vitest';
import { WebSocket, type RawData } from 'ws';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth-sessions';
import { until } from '@opencrane/authz-fixture';
import { history } from '@opencrane/event-store/event-history';
import { freePort } from '@opencrane/nats-network-fixture/ports';
import { helloEchoSchema, helloMessageSchema } from '@opencrane/protocol-connection-checks';
import { liveViewAdmissionSchema } from '@opencrane/protocol-computers-viewing';

import { attachWebSocketServer } from '../../../../src/realtime/websocket.ts';
import { nextBinaryMessage } from '../../../support/viewing/viewer-messages.ts';
import { viewFixture } from '../../../support/viewing/view-fixture.ts';

const webProxy = 'web';
const stackProxy = 'dev-stack';
const proxySources = [webProxy, stackProxy] as const;
const secondsInMs = 1_000;
const sessionLifetimeSeconds = 120;
const probeTimeoutMs = 1_000;
const handshakeTimeout = 2_000;
const startupTimeoutMs = 90_000;
const scenarioTimeoutMs = 120_000;
const greeting = helloMessageSchema.shape.type.value;
const viewerBanner = 'RFB 003.008\n';

type ViewFixture = Awaited<ReturnType<typeof viewFixture>>;
type ProxySource = typeof proxySources[number];
type ViewRow = Awaited<ReturnType<typeof history>>[number];

const flag = z.boolean();
const route = z.object({
  target: z.string(),
  changeOrigin: flag,
  secure: flag,
  ws: flag.optional(),
});
const routes = z.record(z.string(), route);

/** Send the initial remote desktop protocol bytes without launching a computer. */
function openDesktop(): Promise<Duplex>
{
  const readable = new PassThrough();
  const writable = new PassThrough();
  writable.resume();
  readable.write(Buffer.from(viewerBanner));
  return Promise.resolve(Duplex.from({ readable, writable }));
}

/** Keep the checked Web paths and redirect only their targets to the test server. */
async function configureWeb(directory: string, backend: string): Promise<string>
{
  const location = directory + '/proxy.json';
  const contents = await readFile('apps/web/dev/proxy.conf.json', 'utf8');
  const config = routes.parse(JSON.parse(contents));
  for (const entry of Object.values(config))
    entry.target = backend;
  await writeFile(location, JSON.stringify(config));
  return location;
}

/** Generate the stack config in a disposable directory, leaving the shared stack alone. */
async function configureStack(directory: string, backend: string): Promise<string>
{
  const stack = directory + '/stack';
  const address = new URL(backend);
  const env = { ...process.env, DEV_STACK_DIR: stack, SERVER_PORT: address.port };
  const generator = `
    import { prepareDirectory, generate, save } from './infra/dev-stack/config.ts';
    import { readFile } from 'node:fs/promises';
    await prepareDirectory();
    await save('zitadel-client-secret', 'test-only');
    const settings = await readFile('infra/dev-stack/zitadel.json', 'utf8');
    await generate(JSON.parse(settings).origin);
  `;
  const flags = ['--experimental-strip-types', '--input-type=module', '-e', generator];
  const execute = promisify(execFile);
  await execute('node', flags, { env });
  return stack + '/proxy.json';
}

/** Exercise the coloured Angular output used on the hosted runners. */
function serveWebsite(port: number, proxy: string)
{
  const args = [
    '../../node_modules/@angular/cli/bin/ng.js', 'serve', '--host=127.0.0.1',
    '--port=' + port, '--proxy-config=' + proxy, '--watch=false', '--prebundle=false',
  ];
  const env = { ...process.env, NO_COLOR: '', FORCE_COLOR: '1' };
  return spawn('node', args, { cwd: 'apps/web', stdio: ['ignore', 'pipe', 'pipe'], env });
}

/** Wait for the actual website and retain the build output if Angular cannot serve it. */
async function waitForWebsite(frontend: ChildProcess, origin: string): Promise<void>
{
  let output = '';
  function capture(bytes: Buffer): void
  {
    output += bytes.toString();
  }
  frontend.stdout?.on('data', capture);
  frontend.stderr?.on('data', capture);

  async function ready(): Promise<boolean>
  {
    if (frontend.exitCode !== null)
      throw new Error('Frontend exited: ' + output);
    const signal = AbortSignal.timeout(probeTimeoutMs);
    try
    {
      const response = await fetch(origin, { signal });
      return response.ok;
    }
    catch
    {
      // The socket can still be closed during the first Angular build.
      return false;
    }
  }

  try
  {
    await until(ready, startupTimeoutMs);
  }
  catch (cause)
  {
    throw new Error('Frontend did not become ready: ' + output, { cause });
  }
}

/** Make the API request and both WebSocket upgrades as the same signed-in member. */
function sessionHeaders(fixture: ViewFixture, origin: string)
{
  const exp = Math.floor(Date.now() / secondsInMs) + sessionLifetimeSeconds;
  const session = { sub: 'alice', orgId: 'org-test', roles: [], authTime: 1, exp };
  const token = encodeSession(fixture.config, session);
  const cookie = fixture.config.cookieName + '=' + token;
  return { origin, cookie, 'x-opencrane-view': '1' };
}

/** Read the persisted event names without assuming when the close event reaches storage. */
async function verifyViewEvents(fixture: ViewFixture, sessionId: string): Promise<void>
{
  const stream = 'view-' + sessionId;
  async function closed(): Promise<boolean>
  {
    const rows = await history(fixture.nats.store, stream, 'test');
    return rows.length === 2;
  }
  function eventType(row: ViewRow): string
  {
    return row.event.type;
  }
  await until(closed);
  const rows = await history(fixture.nats.store, stream, 'test');
  const events = rows.map(eventType);
  assert.deepEqual(events, ['computer.view_started', 'computer.view_stopped']);
}

/** Upgrade the ticket, read desktop data and close the session through the proxy. */
async function checkViewer(
  fixture: ViewFixture, headers: ReturnType<typeof sessionHeaders>, sockets: WebSocket[],
): Promise<void>
{
  const options = { method: 'POST', headers };
  const response = await fetch(headers.origin + '/api/conversations/chat/view', options);
  assert.strictEqual(response.status, 200);
  const { ticket, sessionId } = liveViewAdmissionSchema.parse(await response.json());
  const origin = headers.origin.replace('http:', 'ws:');
  const socket = new WebSocket(origin + '/ws/conversations/chat/view', ['binary', ticket],
    { headers, handshakeTimeout });
  sockets.push(socket);
  const received = await nextBinaryMessage(socket);
  assert.deepEqual(received, Buffer.from('RFB 003.008\n'));
  const closed = Promise.withResolvers<void>();
  function markClosed(): void
  {
    closed.resolve();
  }
  socket.once('close', markClosed);
  socket.once('error', closed.reject);
  socket.close();
  await closed.promise;
  await verifyViewEvents(fixture, sessionId);
}

/** Require a valid echo as well as a successful WebSocket upgrade. */
async function checkOrdinarySocket(
  headers: ReturnType<typeof sessionHeaders>, sockets: WebSocket[],
): Promise<void>
{
  const origin = headers.origin.replace('http:', 'ws:');
  const socket = new WebSocket(origin + '/ws', { headers, handshakeTimeout });
  sockets.push(socket);
  const opened = Promise.withResolvers<void>();
  socket.once('open', opened.resolve);
  socket.once('error', opened.reject);
  await opened.promise;
  const reply = Promise.withResolvers<RawData>();
  socket.once('message', reply.resolve);
  socket.once('error', reply.reject);
  const message = { type: greeting, text: 'through frontend' };
  socket.send(JSON.stringify(message));
  const data = await reply.promise;
  if (!Buffer.isBuffer(data))
    throw new Error('Expected a WebSocket echo as bytes');
  const echo = helloEchoSchema.parse(JSON.parse(data.toString('utf8')));
  assert.strictEqual(echo.type, 'hello');
  assert.strictEqual(echo.text, 'through frontend');
}

/** Shut down Angular before the temporary directory and backend disappear. */
async function stopWebsite(frontend: ChildProcess | undefined): Promise<void>
{
  if (!frontend || frontend.exitCode !== null)
    return;
  const exited = Promise.withResolvers<void>();
  function markExited(): void
  {
    exited.resolve();
  }
  frontend.once('exit', markExited);
  frontend.once('error', exited.reject);
  frontend.kill();
  await exited.promise;
}

/** Prove the same viewer flow on each of the proxy configurations developers use. */
async function opensView(source: ProxySource): Promise<void>
{
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  const directory = await mkdtemp(tmpdir() + '/view-proxy-');
  const sockets: WebSocket[] = [];
  const fixture = await viewFixture(openDesktop, origin + '/auth/callback');
  const realtime = attachWebSocketServer(fixture.app.server, fixture.app.log, fixture.config);
  let frontend: ChildProcess | undefined;
  try
  {
    const backend = await fixture.app.listen({ host: '127.0.0.1', port: 0 });
    const configure = source === webProxy ? configureWeb : configureStack;
    const proxy = await configure(directory, backend);
    frontend = serveWebsite(port, proxy);
    await waitForWebsite(frontend, origin);
    const headers = sessionHeaders(fixture, origin);
    await checkViewer(fixture, headers, sockets);
    await checkOrdinarySocket(headers, sockets);
  }
  finally
  {
    for (const socket of sockets)
      socket.terminate();
    await stopWebsite(frontend);
    const closed = Promise.withResolvers<void>();
    function markClosed(): void
    {
      closed.resolve();
    }
    realtime.close(markClosed);
    await closed.promise;
    await fixture.close();
    await rm(directory, { recursive: true, force: true });
  }
}

const proxyCheck = it.each(proxySources);
proxyCheck('opens the viewer through the configured %s frontend proxy', opensView, scenarioTimeoutMs);
