/** @file Expire the first Computer credential while a thread waits to start. */

import { createServer, type IncomingMessage } from 'node:http';
import { vi } from 'vitest';
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { SandboxClient } from '@opencrane/isolation/workloads/kubernetes';
import { SessionExample } from '../../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import { computerChannel } from '../../../../computer/test/support/bridge/channel.ts';
import { replayedInput } from './replay.ts';
import type { ReplayedInput } from './replay.types.ts';

type Driver = Parameters<typeof computerChannel>[0];
type DriverInput = Parameters<Driver['rpc']>[1];
type Credential = Pick<Parameters<SandboxClient['credentials']>[1], 'value' | 'expiresAt'>;
const initialLeaseMs = 150;
const replacementLeaseMs = 60_000;

/** Record the credential used at the proxy before the real channel checks its expiry. */
function expiryListener()
{
  const server = createServer();
  const connections: string[] = [];
  const closed = Promise.withResolvers<number>();

  function recordClose()
  {
    closed.resolve(Date.now());
  }

  function observeFirstSocket(socket: import('node:net').Socket)
  {
    socket.once('close', recordClose);
  }

  const token = z.string();
  function proxyRequest(request: IncomingMessage)
  {
    const bearer = token.parse(request.headers['x-bridge-token']);
    connections.push(bearer);
    request.url = '/bridge';
  }

  server.once('connection', observeFirstSocket);
  server.on('upgrade', proxyRequest);
  return { server, connections, expired: closed.promise };
}

/** Deliver a new bearer for every connection while retaining the exact expiry seen by the driver. */
function installCredentials(credentials: Credential[])
{
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  function install(_computerId: string, token: Credential)
  {
    const leaseMs = credentials.length ? replacementLeaseMs : initialLeaseMs;
    credentials.push({ value: token.value, expiresAt: Date.now() + leaseMs });
    return Promise.resolve();
  }

  const delivery = vi.spyOn(kube, 'credentials');
  delivery.mockImplementation(install);
  return { kube, delivery };
}

/** Hold the message until the first credentials expire. Record which connection starts each turn. */
export async function expiryChannel(directory: string)
{
  const credentials: Credential[] = [];
  const delivered: ReplayedInput[] = [];
  const deliveryCredentials: Array<string | undefined> = [];
  const { server, connections, expired } = expiryListener();

  function credential()
  {
    return credentials.at(-1)!;
  }

  function grant()
  {
    return Promise.resolve();
  }

  async function rpc(method: string, input: DriverInput)
  {
    if (method === SessionExample.StartThread)
      await expired;

    if (method === SessionExample.StartTurn) {
      const turn = replayedInput.parse(input);
      delivered.push(turn.input);
      deliveryCredentials.push(connections.at(-1));
    }
    return { thread: { id: 'thread' } };
  }

  const driver = { journal: `${directory}/reports`, credential, grant, rpc };
  const { channel, listen } = computerChannel(driver, server);
  const address = await listen();
  const { kube, delivery } = installCredentials(credentials);
  const proxyUrl = `http://127.0.0.1:${address.port}`;

  async function close()
  {
    delivery.mockRestore();
    await channel.close();
    server.close();
  }

  return {
    kube, proxyUrl, channel, close, expired,
    connections, credentials, delivered, deliveryCredentials,
  };
}

const claimed = 'computer.claimed';
const ready = 'computer.ready';
const appended = 'appended';
const system = 'system';

/** Publish a claimed and then ready Computer so the real bridge watcher opens a connection. */
export async function publishReadyComputer(store: EventStore)
{
  let sequence = 0;
  for (const type of [claimed, ready]) {
    const identity = type === claimed ? { tokenId: 'token:test' } : { podUid: 'pod' };
    const data = { computerId: 'computer', assistantId: 'assistant', generation: 1, ...identity };
    const now = new Date();
    const event = {
      id: type, commandId: type, type, silo: 'test', subject: 'computer-assistant', source: 'test',
      principal: { kind: system, id: 'test' }, time: now.toISOString(), data,
    } as const;
    const append = { expectedSequence: sequence, event };
    const result = await store.append(append);
    if (result.status !== appended)
      throw new Error('Computer fixture failed');

    sequence = result.sequence;
  }
}
