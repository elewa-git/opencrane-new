/** @file Open the authenticated connection to a Computer and stop if its wake is cancelled. */
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { computerTokenAudience, type tokenIssuer } from '@opencrane/auth/tokens';
import { readBeforeDeadline } from '@opencrane/event-store/jetstream';
import type { Logger } from '@opencrane/observability/service-logger.types';
import { SandboxClient } from '@opencrane/isolation/workloads/kubernetes';
import { executorStop } from '../../computers/desktop/stop-executor.ts';
import { readyBridgePass } from './bridge-control.ts';
import type { WatchOptions } from '../turns/bridge-conversation.types.ts';
import type { BridgeInput, WakeControl } from '../reports/reports.types.ts';

type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;
const approvalSupported = 'true';
const wholeNumber = z.int();
const generationSchema = wholeNumber.positive();

/** Refuse the next step once the wake has expired or been cancelled. */
export function requireWakeLive(control?: WakeControl)
{
  if (control?.signal.aborted || performance.now() >= (control?.deadline ?? Infinity)) {
    throw new Error('Bridge opening cancelled');
  }
}

/** Open the socket and close it if the wake ends before it connects. */
export async function openBridgeSocket(input: BridgeInput, control?: WakeControl)
{
  requireWakeLive(control);
  const socketOptions = { headers: { 'x-bridge-token': input.bearer },
    maxPayload: 256 * 1024, handshakeTimeout: 5000 };
  const socket = new WebSocket(input.url, socketOptions);
  let approvalWaiting = false;
  /** Note whether this Computer can wait for a tool approval. */
  function readSupport(response: import('node:http').IncomingMessage)
  {
    approvalWaiting = response.headers['x-opencrane-approval-waiting'] === approvalSupported;
  }
  /** Close a failed or cancelled connection at once. */
  function terminateSocket()
  {
    socket.terminate();
  }
  /** Release the cancellation listener once the caller owns the socket. */
  function stopWatching()
  {
    control?.signal.removeEventListener('abort', terminateSocket);
  }
  /** Wait for the connection to be accepted. */
  async function waitForOpen(): Promise<void>
  {
    await once(socket, 'open');
  }
  socket.on('upgrade', readSupport);
  socket.on('error', terminateSocket);
  control?.signal.addEventListener('abort', terminateSocket, { once: true });
  try {
    if (control)
      await readBeforeDeadline(waitForOpen, control.deadline, control.signal);
    else
      await waitForOpen();
    requireWakeLive(control);
  } catch (error) {
    socket.terminate();
    stopWatching();
    throw error;
  }
  return {
    socket,
    stopWatching,
    /** Read the support reported when the connection was upgraded. */
    get approvalWaiting()
    {
      return approvalWaiting;
    },
  };
}

/** A connection reports why the Computer was rejected, if it was. */
type BridgeConnection = { socket: WebSocket; rejection: string | undefined };

/** Bring together the services needed to reach one Computer. */
type BridgeOpening<Link extends BridgeConnection> = {
  options: WatchOptions;
  tokens: Tokens;
  kube: SandboxClient;
  proxyUrl: string;
  computer: Pick<BridgeInput, 'computerId' | 'assistantId'>;
  refused: Set<string>;
  logger: Logger;
  connect: (options: WatchOptions, input: BridgeInput, tokens: Tokens,
    control?: WakeControl) => Promise<Link>;
};

/** Issue a pass, install it on the Computer and connect with the same generation. */
export async function openBridge<Link extends BridgeConnection>(opening: BridgeOpening<Link>,
  control?: WakeControl)
{
  const { options, tokens, kube, proxyUrl, computer, refused, logger, connect } = opening;
  requireWakeLive(control);
  const token = await readyBridgePass(options, computer, tokens, control);
  requireWakeLive(control);
  /** Read the generation from the signed pass, not from the request. */
  function verifyPass()
  {
    return tokens.verify(token.value, computerTokenAudience);
  }
  const claims = control
    ? await readBeforeDeadline(verifyPass, control.deadline, control.signal)
    : await verifyPass();
  requireWakeLive(control);
  const generation = generationSchema.parse(claims['generation']);
  /** Give the Computer the pass it should expect from the Server. */
  function installCredentials()
  {
    return kube.credentials(computer.computerId, token, tokens.jwks.keys[0], true,
      control?.signal);
  }
  if (control)
    await readBeforeDeadline(installCredentials, control.deadline, control.signal);
  else
    await installCredentials();
  requireWakeLive(control);
  const proxy = proxyUrl.replace('http:', 'ws:');
  const pod = `${proxy}/api/v1/namespaces/${kube.namespace}/pods/${computer.computerId}:8081`;
  const input = { ...computer, generation, bearer: token.value, url: `${pod}/proxy/bridge` };
  const stopExecution = executorStop(kube.kubeconfig, kube.namespace);
  const bridgeOptions = { ...options, stopExecution };
  const connected = await connect(bridgeOptions, input, tokens, control);
  try {
    requireWakeLive(control);
  } catch (error) {
    connected.socket.terminate();
    throw error;
  }
  /** Stop reconnecting to a Computer whose report was rejected. */
  function recordRejection()
  {
    if (!connected.rejection)
      return;
    refused.add(computer.computerId);
    const details = { computerId: computer.computerId, reason: connected.rejection };
    logger.error(details, 'Bridge recovery stopped; report rejected');
  }
  connected.socket.once('close', recordRejection);
  if (connected.socket.readyState === connected.socket.CLOSED)
    recordRejection();
  return connected;
}
