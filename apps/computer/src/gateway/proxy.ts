/** @file Route Codex model and tool calls through the gateway under a live turn grant. */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type Server, type ServerResponse }
  from 'node:http';

import { privateCallers } from '@opencrane/computers-private-callers';
import { modelGatewayRequest, responsesPath } from '@opencrane/models-routing';

import { body, json } from '../codex/http.ts';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import { turnEnded } from '../turns/access/messages.ts';
import { approvalHolds } from '../turns/approval-holds.ts';
import { webAccess } from '../web/web-access.ts';
import { mcpProxy } from './mcp-proxy.ts';
import type { ProxyGrant } from './tools/proxy.types.ts';
import { ProxyControlPath } from './proxy-control.ts';
import { proxyRequests } from './proxy-requests.ts';

const callerBytes = 32;
const proxyRequestTimeoutMs = 17 * 60_000;
const absentCredential = '';

// Let Codex use the computer for ten minutes before it needs a new turn grant.
const CALLER_CREDENTIAL_LIFETIME_MS = 600_000;
// Match the two-minute limit on turn tokens in libs/auth/tokens/src/tokens.ts.
const MAX_TURN_GRANT_LIFETIME_MS = 120_000;
// Close a model request after two minutes without activity on its connection.
const UPSTREAM_REQUEST_TIMEOUT_MS = 120_000;

interface ProxyOptions
{
  callerPath: string;
  controlSocket: string;
  port: number;
  webDirectory?: string;
}
const DEFAULT_PROXY_OPTIONS: ProxyOptions = {
  callerPath: '/home/codex/caller', controlSocket: '/run/codex/control.sock', port: 8080,
};
/** Report that approvals cannot wait without a notification handler. */
function unavailableWaiting()
{
  return false;
}
/** Refuse to renew access without a renewal service. */
function unavailableRenewal()
{
  return Promise.reject(new Error('Approval unavailable'));
}
const UNAVAILABLE_APPROVALS = { waiting: unavailableWaiting, renew: unavailableRenewal };

/** Connect the Web request exchange to the current turn grants. */
function startWebAccess(directory: string | undefined, gateway: string,
  turns: Map<string, ProxyGrant>, callers: ReturnType<typeof privateCallers>)
{
  if (!directory) {
    return undefined;
  }
  /** Decide whether the given turn may use Web access. */
  function permitsWeb(turnId: string)
  {
    // Keep private grants out of the shell web exchange, including renewed grants.
    return callers.permits(undefined, turnId);
  }
  return webAccess(directory, gateway, turns, permitsWeb);
}

/** Generate the Computer credential independently of the grants for individual turns. */
function newCaller()
{
  const token = randomBytes(callerBytes);
  return token.toString('hex');
}

/** Keep one live set of grants for the control socket and the model and tool listeners. */
function proxyAccess(
  gateway: string, options: ProxyOptions, approvalDriver: Parameters<typeof approvalHolds>[0],
)
{
  const deadline = Date.now() + CALLER_CREDENTIAL_LIFETIME_MS;
  const turns = new Map<string, ProxyGrant>();
  const cancelledTurns = new Set<string>();
  const requests = proxyRequests();
  const approvals = approvalHolds(approvalDriver);
  const mcp = mcpProxy(gateway, turns, approvals);
  /** Drop pending requests and permissions when a turn ends. */
  function dropTurnAccess(turnId: string, thread?: string)
  {
    cancelledTurns.add(turnId);
    if (thread && turns.get(thread)?.turnId === turnId)
      turns.delete(thread);
    mcp.dropTurn(turnId);
    requests.drop(turnId);
    web?.drop(turnId);
  }
  const privateAuthority = privateCallers(dropTurnAccess);
  const web = startWebAccess(options.webDirectory, gateway, turns, privateAuthority);
  /** Check whether the caller belongs to a private session. */
  function privateCaller(binding: Parameters<typeof privateAuthority.register>[0])
  {
    if (cancelledTurns.has(binding.turnId))
      throw new Error(turnEnded);
    for (const grant of turns.values()) {
      if (grant.turnId === binding.turnId)
        throw new Error('Turn already granted');
    }
    const registration = privateAuthority.register(binding);
    const turnId = binding.turnId;
    /** Bind the proxy to the current private caller. */
    function bind(thread: string)
    {
      // Refuse existing ordinary work before recording ownership of this thread.
      const grant = turns.get(thread);
      if (grant && grant.turnId !== turnId)
        throw new Error('Private caller refused');
      mcp.checkPrivateThread(thread, turnId);
      registration.bind(thread);
    }
    return { caller: registration.caller, bind, close: registration.close };
  }
  return {
    gateway, deadline, turns, cancelledTurns, requests, approvals, mcp, web,
    dropTurnAccess, privateAuthority, privateCaller,
  };
}

type ProxyAccess = ReturnType<typeof proxyAccess>;

/** Register a catalogue or update a grant only after checking the bridge credential. */
async function handleControl(
  req: IncomingMessage, res: ServerResponse, access: ProxyAccess, controlKey?: string,
)
{
  const { cancelledTurns, privateAuthority, mcp, turns, dropTurnAccess } = access;
  if (controlKey && !ordinaryCaller(req.headers.authorization, controlKey, Infinity)) {
    json(res, { error: 'control' }, 401);
    return;
  }
  const input = jsonObject(await body(req));
  if (req.method !== 'POST')
    throw new Error('Bad request');
  if (req.url === ProxyControlPath.Catalogue) {
    const turnId = input['turnId'];
    if (typeof turnId !== 'string')
      throw new Error('Bad request');
    if (cancelledTurns.has(turnId))
      throw new Error(turnEnded);
    const restricted = privateAuthority.check(input);
    mcp.catalogue(input, restricted);
    access.deadline = Date.now() + CALLER_CREDENTIAL_LIFETIME_MS;
    json(res, { ok: true });
    return;
  }
  if (req.url === ProxyControlPath.Ready) {
    await mcp.discovered(input);
    json(res, { ok: true });
    return;
  }
  if (req.url === ProxyControlPath.DropCatalogue) {
    mcp.drop(input);
    json(res, { ok: true });
    return;
  }
  if (typeof input['thread'] !== 'string' || typeof input['turnId'] !== 'string') {
    throw new Error('Bad request');
  }
  if (req.url === ProxyControlPath.Drop) {
    privateAuthority.remove(input['turnId']);
    // Remove access before acknowledging Stop, including work that is still fetching a page.
    dropTurnAccess(input['turnId'], input['thread']);
    mcp.dropThread(input['thread'], input['turnId']);
  } else if (req.url === ProxyControlPath.Grant) {
    if (cancelledTurns.has(input['turnId']))
      throw new Error(turnEnded);
    privateAuthority.check(input);
    const grant = readGrant(input, input['turnId']);
    access.deadline = Date.now() + CALLER_CREDENTIAL_LIFETIME_MS;
    turns.set(input['thread'], grant);
    mcp.extendThread(input['thread'], grant.expires);
  } else {
    json(res, { error: 'path' }, 404);
    return;
  }
  json(res, { ok: true });
}

/** Keep an existing upstream status if a stream has already started. */
function endFailure(res: ServerResponse, status: number)
{
  if (!res.headersSent)
    res.writeHead(status);
  res.end();
}

/** Route one authorised MCP or model request and track it until Stop or completion. */
async function handleRequest(
  req: IncomingMessage, res: ServerResponse, access: ProxyAccess, caller: string,
)
{
  const { privateAuthority, mcp, turns, requests, gateway } = access;
  const privateTurn = privateAuthority.identify(req.headers.authorization ?? absentCredential);
  const ordinary = ordinaryCaller(req.headers.authorization, caller, access.deadline);
  if (!privateTurn && !ordinary) {
    json(res, { error: 'caller' }, 401);
    return;
  }
  if (req.url?.startsWith('/mcp/')) {
    /** Check that the caller may act on the selected turn. */
    function permits(turnId: string, thread?: string)
    {
      return privateAuthority.permits(privateTurn, turnId, thread);
    }
    await mcp.handle(req, res, permits);
    return;
  }
  const thread = req.headers['session-id'];
  const grant = typeof thread === 'string' ? turns.get(thread) : undefined;
  if (!grant || Date.now() >= grant.expires
    || !privateAuthority.permits(privateTurn, grant.turnId, String(thread))) {
    json(res, { error: 'no live turn' }, 403);
    return;
  }
  if (req.url !== responsesPath || req.method !== 'POST') {
    json(res, { error: 'route' }, 404);
    return;
  }
  const payload = jsonObject(await body(req));
  // Recheck after reading the body: Stop may have removed this pass while it arrived.
  if (turns.get(String(thread)) !== grant || Date.now() >= grant.expires
    || !privateAuthority.permits(privateTurn, grant.turnId, String(thread))) {
    json(res, { error: 'no live turn' }, 403);
    return;
  }
  const { path, headers, raw } = modelGatewayRequest(grant, String(thread), payload);
  const receiveModelResponse = requests.forward.bind(undefined, grant.turnId, res);
  const options = { method: 'POST', headers };
  const outgoing = request(gateway + path, options, receiveModelResponse);

  /** Stop an inactive upstream connection before releasing the pending request. */
  function expireRequest()
  {
    outgoing.destroy();
  }
  /** Indicate a gateway failure without forwarding any private response text. */
  function gatewayFailure()
  {
    endFailure(res, 502);
  }
  outgoing.setTimeout(UPSTREAM_REQUEST_TIMEOUT_MS, expireRequest);
  outgoing.on('error', gatewayFailure);
  requests.track(grant.turnId, outgoing, res);
  outgoing.end(raw);
}

/** Limit the local control socket to the bridge before starting the HTTP listener. */
async function startControl(socket: string, access: ProxyAccess, controlKey?: string)
{
  /** Return a single safe response if a command cannot be checked. */
  function receiveControl(req: IncomingMessage, res: ServerResponse)
  {
    /** Keep the invalid command and private credentials out of the response. */
    function refuseControl()
    {
      json(res, { error: 'bad input' }, 400);
    }
    const pending = handleControl(req, res, access, controlKey);
    void pending.catch(refuseControl);
  }
  const control = createServer(receiveControl);
  const ready = Promise.withResolvers<void>();
  /** Mark the socket ready only after restricting it to the current user. */
  function restrictSocket()
  {
    chmodSync(socket, 0o600);
    ready.resolve();
  }
  control.once('error', ready.reject);
  control.listen(socket, restrictSocket);
  await ready.promise;
  return control;
}

/** Wait for all active connections to close and propagate any listener failure. */
function closeListener(listener: Server)
{
  const stopped = Promise.withResolvers<void>();
  /** Surface a listener failure to the caller that requested shutdown. */
  function closed(error?: Error)
  {
    if (error)
      stopped.reject(error);
    else
      stopped.resolve();
  }
  listener.close(closed);
  return stopped.promise;
}

/** Check the caller and live turn before forwarding requests to the configured gateway. */
export async function proxy(
  gateway: string, options = DEFAULT_PROXY_OPTIONS, caller = newCaller(),
  approvalDriver: Parameters<typeof approvalHolds>[0] = UNAVAILABLE_APPROVALS, controlKey?: string,
)
{
  const access = proxyAccess(gateway, options, approvalDriver);
  const { privateCaller, privateAuthority, approvals, mcp, web, requests } = access;
  writeFileSync(options.callerPath, caller, { mode: 0o600 });
  const control = await startControl(options.controlSocket, access, controlKey);
  /** Handle a request without exposing caller credentials when its body is invalid. */
  function receive(req: IncomingMessage, res: ServerResponse)
  {
    /** Finish malformed input without replacing headers already sent to the client. */
    function badRequest()
    {
      endFailure(res, 400);
    }
    const pending = handleRequest(req, res, access, caller);
    void pending.catch(badRequest);
  }
  const server = createServer(receive);
  // Allow a tool request to wait for a decision and still return its result.
  server.requestTimeout = proxyRequestTimeoutMs;
  const listening = Promise.withResolvers<void>();
  server.once('error', listening.reject);
  server.listen(options.port, '127.0.0.1', listening.resolve);
  await listening.promise;
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Proxy listen failed');

  /** Report whether a private call still needs the proxy. */
  function hasHeldPrivateCall()
  {
    return mcp.hasHeldPrivateCall;
  }

  /** Release Web and private callers before closing both listeners. */
  async function close()
  {
    web?.close();
    privateAuthority.close();
    server.closeAllConnections();
    control.closeAllConnections();
    const listeners = [server, control];
    const closing = listeners.map(closeListener);
    await Promise.all(closing);
  }
  return {
    caller, approvals, modelRefusal: requests.modelRefusal,
    retainedCall: mcp.retainedCall, privateCaller, privateAuthority,
    hasHeldPrivateCall, url: `http://127.0.0.1:${address.port}`, close,
  };
}

/** Read the grant fields needed to route an authorised request. */
function readGrant(input: JsonObject, turnId: string): ProxyGrant
{
  if (typeof input['computer'] !== 'string' || typeof input['token'] !== 'string'
    || typeof input['expires'] !== 'number' || !Number.isSafeInteger(input['expires'])
    || input['expires'] <= Date.now()
    || input['expires'] > Date.now() + MAX_TURN_GRANT_LIFETIME_MS) {
    throw new Error('Bad grant');
  }
  const grant: ProxyGrant = { turnId, computer: input['computer'],
    token: input['token'], expires: input['expires'] };
  if (typeof input['conversation'] === 'string')
    grant.conversation = input['conversation'];
  if (typeof input['computerId'] === 'string')
    grant.computerId = input['computerId'];
  if (typeof input['generation'] === 'number')
    grant.generation = input['generation'];
  return grant;
}

/** Check the ordinary caller credential and its deadline. */
function ordinaryCaller(authorization: string | undefined, caller: string, deadline: number)
{
  const supplied = Buffer.from(authorization ?? absentCredential);
  const expected = Buffer.from(`Bearer ${caller}`);
  return Date.now() < deadline && supplied.length === expected.length
    && timingSafeEqual(supplied, expected);
}
