/** @file Connect a private Codex child to one authorised thread and its Memory requests. */

import { once } from 'node:events';
import { connect } from 'node:net';
import { privateLaunchContext } from './private-launch-context.ts';
import { requestPrivateLaunch } from './private-launch.ts';
import { checkedRpc } from '../codex/notifications/request-reply.ts';
import type { JsonObject } from '../json/message.types.ts';
import { codexConnection } from '../codex/codex-connection.ts';
import { nativeRequests } from '../turns/threads/native-requests.ts';
import { CodexHandshake, CodexRequest } from '../codex/notifications/requests.ts';
import { CodexNotification } from '../codex/notifications/methods.ts';
import { CodexNativeRequest, CodexToolConsent } from '../codex/notifications/native.ts';
import { jsonObject } from '../json/message.ts';
import { isEphemeralThread, threadReply } from '../turns/threads/loading/thread-reply.ts';
import type { proxy } from '../gateway/proxy.ts';

type SessionOwner = {
  thread?: string;
};

type SessionOptions = {
  runtimeProxy: Pick<Awaited<ReturnType<typeof proxy>>, 'privateCaller'>
    & Partial<Pick<Awaited<ReturnType<typeof proxy>>, 'privateAuthority'>>;
  generation: number;
  launchKey: string;
  initialiseParams: JsonObject;
  notification(this: void, message: JsonObject): void;
};

/** Match a private message to the owning thread. */
function matchesPrivateThread(method: string, params: JsonObject, thread?: string)
{
  if (!thread)
    return true;
  if (method === CodexRequest.ThreadStart)
    return false;
  // Keep these process-wide requests empty. This process owns just one private thread.
  if (method === CodexRequest.ReloadToolServers || method === CodexRequest.ThreadLoadedList) {
    return Object.keys(params).length === 0;
  }
  return params['threadId'] === thread;
}

/** Open the local channel for private requests and watch the supervisor. */
function privateSocket(signal: AbortSignal, expires: number, revoke: () => void)
{
  const socket = connect({ path: '/run/executor/private.sock', allowHalfOpen: true });
  const connecting = new AbortController();
  let ended = false;
  // Only the supervisor ends its writing side after the child exits and its home is removed.
  const exited = Promise.withResolvers<void>();
  const expiry = setTimeout(close, expires - Date.now());
  /** Close the connection and release the session resources. */
  function close()
  {
    if (ended)
      return;
    ended = true;
    revoke();
    clearTimeout(expiry);
    signal.removeEventListener('abort', close);
    // Settle startup even when Stop closes the socket without an error.
    connecting.abort();
    socket.end();
  }
  /** End the session if the supervisor exits. */
  function supervisorExited()
  {
    exited.resolve();
    close();
  }
  signal.addEventListener('abort', close, { once: true });
  socket.once('end', supervisorExited);
  socket.once('close', close);
  /** Let callers await the end of the private session. */
  function closedPromise(resolve: () => void)
  {
    socket.once('close', resolve);
  }
  const closed = new Promise<void>(closedPromise);
  const connectOptions = { signal: connecting.signal };
  /** Wait for the socket without exposing the untyped event arguments. */
  async function waitForConnection(): Promise<void>
  {
    await once(socket, 'connect', connectOptions);
  }
  const connected = waitForConnection();
  socket.on('error', close);
  return { socket, close, closed, exited: exited.promise, connected };
}

/** Route private events and consent prompts only to the thread that owns this connection. */
function privateUpdates(owner: SessionOwner, notification: SessionOptions['notification'],
  close: () => void)
{
  let nativeTurnId: string | undefined;
  let memoryServerKey: string | undefined;
  /** Record the Memory consent that may be used for this operation. */
  function allowMemoryConsent(serverKey: string)
  {
    memoryServerKey = serverKey;
  }
  /** Match an incoming consent request to the saved permission. */
  function permitPrivateConsent(message: JsonObject)
  {
    const params = jsonObject(message['params']);
    const metadata = jsonObject(params['_meta']);
    return Boolean(owner.thread && nativeTurnId && memoryServerKey
      && params['threadId'] === owner.thread && params['turnId'] === nativeTurnId
      && params['serverName'] === memoryServerKey && params['mode'] === CodexToolConsent.Form
      && metadata['codex_approval_kind'] === CodexToolConsent.ToolCall);
  }
  /** Route a private message only to the handler that owns it. */
  function dispatchPrivateMessage(message: JsonObject)
  {
    if (answerPrivateRequest(message))
      return;
    const params = message['params'];
    if (!params || typeof params !== 'object' || !('threadId' in params)
      || params['threadId'] !== owner.thread)
      return;
    if (message['method'] === CodexNotification.TurnStarted) {
      const details = jsonObject(params);
      const turn = jsonObject(details['turn']);
      if (typeof turn['id'] === 'string')
        nativeTurnId = turn['id'];
    }
    if (message['method'] === CodexNotification.TurnCompleted)
      nativeTurnId = undefined;
    notification(message);
  }
  /** Read and dispatch a message from the private connection. */
  function privateMessage<Message extends object>(message: Message)
  {
    try {
      dispatchPrivateMessage(jsonObject(message));
    } catch {
      close();
    }
  }
  let answerPrivateRequest: ReturnType<typeof nativeRequests>;
  /** Record a refused private request without exposing its contents. */
  function reportPrivateRequest(message: JsonObject)
  {
    if (message['method'] === CodexNativeRequest.Consent
      && jsonObject(message['params'])['threadId'] === owner.thread)
      notification(message);
  }

  /** Install the request handler before the child can send its first message. */
  function attach(socket: ReturnType<typeof connect>)
  {
    const handlers = { message: privateMessage, failed: close };
    const connection = codexConnection(socket, socket, handlers);
    answerPrivateRequest = nativeRequests(connection.respond, reportPrivateRequest, true,
      permitPrivateConsent);
    return connection;
  }
  return { attach, allowMemoryConsent };
}

/** Open a dedicated connection and restrict native requests to this session. */
export async function openPrivateSession(options: SessionOptions)
{
  const { runtimeProxy, generation, launchKey, initialiseParams, notification } = options;
  const pendingLaunch = privateLaunchContext.getStore();
  if (!pendingLaunch || pendingLaunch.abort.signal.aborted)
    throw new Error('Private launch unavailable');
  const launch = pendingLaunch;
  const binding = { turnId: launch.turnId, conversation: launch.conversation,
    generation, inputGeneration: 1, expires: launch.expires };
  const registration = runtimeProxy.privateCaller(binding);
  const pending = privateSocket(launch.abort.signal, binding.expires, registration.close);
  const { socket, close, closed, exited } = pending;
  const owner: SessionOwner = {};
  const { attach, allowMemoryConsent } = privateUpdates(owner, notification, close);
  let connection: ReturnType<typeof codexConnection>;
  try {
    await pending.connected;
    await requestPrivateLaunch(socket, launchKey, registration.caller);
    connection = attach(socket);
    socket.resume();
    await connection.rpc(CodexHandshake.Initialise, initialiseParams);
    connection.notify(CodexHandshake.Ready, {});
  } catch (cause) {
    close();
    throw new Error('Private Codex unavailable', { cause });
  }
  const call = checkedRpc(connection);
  /** Send a private call through the live session. */
  async function rpc(method: string, params: JsonObject)
  {
    try {
      if (socket.destroyed || !matchesPrivateThread(method, params, owner.thread)) {
        throw new Error('Private thread refused');
      }
      const result = await call(method, params);
      if (method === CodexRequest.ThreadStart) {
        const { thread, id } = threadReply(result, 'Private thread refused');
        if (owner.thread || !isEphemeralThread(thread) || socket.destroyed)
          throw new Error('Private thread refused');
        registration.bind(id);
        owner.thread = id;
        launch.thread = id;
      }
      return result;
    } catch (cause) {
      close();
      throw new Error('Private thread refused', { cause });
    }
  }
  const authority = runtimeProxy.privateAuthority;
  const recallOwner = authority ? { ...binding, registration, caller: registration.caller,
    authority } : undefined;
  return { rpc, close, closed, exited, recallOwner, allowMemoryConsent };
}
