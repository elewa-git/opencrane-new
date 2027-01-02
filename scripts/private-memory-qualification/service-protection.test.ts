/** @file Check which application can open each local process protection socket. */
import { once } from 'node:events';
import { connect, createServer, type Server } from 'node:net';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';

import { prepareServiceProtection } from '@opencrane/isolation-protection/service';
import { runnerProtected } from '@opencrane/isolation-protection/runner';
import {
  startBridgeProtection,
  startProxyProtection,
  startSupervisorProtection,
} from '../../apps/computer/src/supervisor/service-protection.ts';
import { startServerProtection } from '../../apps/server/src/service-protection.ts';

vi.mock('node:net', { spy: true });
vi.mock('@opencrane/isolation-protection/runner', { spy: true });

const challenge = '11111111-1111-4111-8111-111111111111\n';
const reply = '11111111-1111-4111-8111-111111111111|true\n';
const net = await vi.importActual<typeof import('node:net')>('node:net');

function resetNativeProof()
{
  vi.mocked(createServer).mockClear();
  vi.mocked(createServer).mockImplementation(net.createServer);
  vi.mocked(runnerProtected).mockReset();
  vi.mocked(runnerProtected).mockReturnValue(true);
}

beforeEach(resetNativeProof);

function openedListener(): Server
{
  const result = vi.mocked(createServer).mock.results.at(-1);
  if (result?.type !== 'return')
    throw new Error('Protection server did not start');
  const server = result.value;

  function closeListener(): Promise<void>
  {
    return server[Symbol.asyncDispose]();
  }

  onTestFinished(closeListener);
  return server;
}

async function ask(role: string, message = challenge): Promise<string>
{
  const socket = connect('\0opencrane-private-' + role);
  await once(socket, 'connect');
  const chunks: Buffer[] = [];
  function collect(chunk: Buffer)
  {
    chunks.push(chunk);
  }

  socket.on('data', collect);
  socket.write(message);
  await once(socket, 'close');
  return Buffer.concat(chunks).toString('utf8');
}

function prepareOnly()
{
  const service = prepareServiceProtection('bridge');
  expect(service?.address).toBe('\0opencrane-private-bridge');
  expect(createServer).not.toHaveBeenCalled();
}

async function requireNativeProof()
{
  vi.mocked(runnerProtected).mockReturnValue('helper_unavailable');
  await startServerProtection();
  await startBridgeProtection();
  await startSupervisorProtection();
  await startProxyProtection(() => true);
  expect(createServer).not.toHaveBeenCalled();
}

async function interruptedClient(start: () => Promise<void>)
{
  await start();
  const server = openedListener();
  const client = new net.Socket();
  server.emit('connection', client);
  client.emit('data', Buffer.from(challenge));

  function disconnect()
  {
    client.emit('error', new Error('ECONNRESET'));
  }

  expect(disconnect).not.toThrow();
  expect(client.destroyed).toBe(true);
  expect(server.listening).toBe(true);
}

async function rejectConflictingBind()
{
  await startServerProtection();
  openedListener();
  await expect(startServerProtection()).rejects.toMatchObject({ code: 'EADDRINUSE' });
  expect(await ask('serverDelivery')).toBe(reply);
}

async function checkEachChallenge()
{
  await startSupervisorProtection();
  openedListener();
  expect(await ask('supervisor', 'invalid\n')).toBe('');
  expect(await ask('supervisor', 'a'.repeat(65))).toBe('');
  expect(await ask('supervisor')).toBe(reply);

  vi.mocked(runnerProtected).mockReturnValue('process_identity_changed');
  expect(await ask('supervisor')).toBe('11111111-1111-4111-8111-111111111111|process_identity_changed\n');
}

async function answersOnlyDuringPrivateWork()
{
  let held = false;
  function privateWorkHeld(): boolean
  {
    return held;
  }

  await startProxyProtection(privateWorkHeld);
  openedListener();
  expect(await ask('proxy')).toBe('');
  held = true;
  expect(await ask('proxy')).toBe(reply);
  held = false;
  expect(await ask('proxy')).toBe('');
}

it('prepares the protected challenge in Isolation without creating a server', prepareOnly);
it('opens no application socket without native proof', requireNativeProof);
it('keeps Server alive after a broken client', () => interruptedClient(startServerProtection));
it('keeps the bridge alive after a broken client', () => interruptedClient(startBridgeProtection));
it('refuses conflicting binds and leaves the original listener available', rejectConflictingBind);
it('rejects malformed requests and checks fresh supervisor proof', checkEachChallenge);
it('answers proxy challenges only while a private tool response is open', answersOnlyDuringPrivateWork);
