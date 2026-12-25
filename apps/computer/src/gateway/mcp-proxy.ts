/**
 * @file Serve the admitted tool catalogue to Codex and pass authorised calls through the gateway.
 */

import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { jsonObject } from '../json/message.ts';
import type { JsonObject, JsonValue } from '../json/message.types.ts';
import type { ToolCatalogue } from '../turns/threads/thread-loads.types.ts';
import { approvalHolds } from '../turns/approval-holds.ts';
import { json } from '../codex/http.ts';
import { parseTools } from '../turns/input/turn-frame.ts';
import type { ToolServer } from '../turns/input/turn-frame.types.ts';
import { hasGatewayRefusalMarker } from './model-refusals.ts';
import { proxyRequests } from './proxy-requests.ts';
import type { ProxyGrant, RetainedCallSignal, RetainedRequest } from './tools/proxy.types.ts';

interface Catalogue {
  restricted: boolean;
  owner: string;
  turnId: string;
  conversation: string;
  thread?: string;
  servers: Map<string, ToolServer>;
  listed: Set<string>;
  expiry: NodeJS.Timeout;
}
const rpcVersion = '2.0';
const approvalRequested = 'approval_requested';
const textContent = 'text';
const retainForRetry = 'retained';
const completeDiscovery = 'complete';
const privateCache = 'private';
const missingPath = '';
const noApproval = '';
const McpMethod = {
  Discover: 'server/discover',
  List: 'tools/list',
  Call: 'tools/call',
} as const;
const supportedMethods = new Set<string>(Object.values(McpMethod));
const VERSION = '2026-07-28';
const discoveryTtlMs = 60_000;
const discoveryWaitMs = 10_000;
const discoveryPollMs = 20;
const gatewayTimeoutMs = 120_000;
const maximumReasonLength = 500;
const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_CATALOGUES = 64;
const MAX_RETAINED_CALLS = 16;
const MAX_RETAINED_BYTES = 8 * 1024 * 1024;
const UNCONFIRMED = 'The tool did not confirm a result. It may have received the request. '
  + 'OpenCrane will not send it again.';
const UNAVAILABLE = 'This tool is not available in this conversation. Nothing was sent.';

/** Own tool discovery, catalogue lifetimes and requests awaiting approval. */
export function mcpProxy(gateway: string, grants: Map<string, ProxyGrant>,
  approvals: ReturnType<typeof approvalHolds>) {
  const catalogues = new Map<string, Catalogue>();
  const current = new Map<string, string>();
  const requests = proxyRequests();
  const retained = new Map<string, RetainedRequest>();
  let retainedBytes = 0;
  let heldPrivateCalls = 0;

  /** Keep a private response alive until the connection releases it. */
  function trackPrivateResponse(load: Catalogue, response: ServerResponse): void {
    if (!load.restricted) return;
    heldPrivateCalls += 1;
    /** Release the private response exactly once. */
    function released(): void {
      heldPrivateCalls -= 1;
    }
    response.once('close', released);
  }

  /** Remove a retained request only if its original caller still owns it. */
  function deleteRetained(approvalId: string, owner: RetainedRequest) {
    if (retained.get(approvalId) !== owner) return;
    retained.delete(approvalId);
    retainedBytes -= owner.raw.length;
  }

  /** Describe a held request without exposing the arguments. */
  function retainedCall(approvalId: string): RetainedCallSignal | undefined {
    const request = retained.get(approvalId);
    if (!request || !approvals.isRetained(approvalId, request.thread)) return undefined;
    const holdExpiry = approvals.retainedExpiresAt(approvalId, request.thread);
    if (!holdExpiry) return undefined;
    const expiresAt = new Date(Math.min(holdExpiry, Date.now() + 5_000)).toISOString();
    return { approvalId: request.approvalId, callId: request.callId,
      turnId: request.turnId, conversationId: request.conversationId,
      computerId: request.computerId, generation: request.generation,
      serverId: request.serverId, connectionId: request.connectionId,
      toolName: request.toolName, expiresAt };
  }

  /** Register the admitted servers for one bounded tool discovery. */
  function catalogue(input: ToolCatalogue | JsonObject, restricted = false) {
    const { key, conversation, thread, turnId } = catalogueBinding(input);
    const owner = JSON.stringify([restricted, restricted ? turnId : conversation]);
    const tools = parseTools(input['tools']);
    const servers = new Map<string, ToolServer>();
    for (const server of tools) {
      if (servers.has(server.key)) throw new Error('Repeated server key');
      for (const text of server.definitions) {
        const { name } = offeredTool(text);
        if (!canRequestTool(server, name)) {
          throw new Error('Tool is not offered');
        }
      }
      servers.set(server.key, server);
    }
    const previous = catalogues.get(key);
    if (previous) {
      bindCatalogue(previous, turnId, conversation, servers, thread, restricted);
      return;
    }
    const oldKey = current.get(owner);
    if (oldKey) drop({ loadKey: oldKey });
    // Refuse more work rather than keep abandoned lists without a memory limit.
    if (catalogues.size >= MAX_CATALOGUES) throw new Error('Too many tool lists');
    /** Remove a catalogue that was abandoned during setup. */
    function expired() { drop({ loadKey: key }); }
    // Remove abandoned registrations even if the bridge cannot reach its control socket.
    const expiry = setTimeout(expired, 120_000);
    expiry.unref();
    const entry: Catalogue = { turnId, conversation, restricted, owner,
      servers, listed: new Set(), expiry };
    if (typeof thread === 'string') entry.thread = thread;
    catalogues.set(key, entry);
    current.set(owner, key);
  }

  /** Release a catalogue and its expiry timer. */
  function drop(input: JsonObject) {
    if (typeof input['loadKey'] !== 'string') throw new Error('Missing tool list address');
    const loadKey = input['loadKey'];
    const load = catalogues.get(loadKey);
    if (load?.thread) {
      endTurnHolds(load.thread, load.turnId);
      requests.drop(load.turnId);
    }
    if (load) clearTimeout(load.expiry);
    catalogues.delete(loadKey);
    if (load && current.get(load.owner) === loadKey) current.delete(load.owner);
  }

  /** Extend expiry for the catalogues still attached to a thread. */
  function extendThread(thread: string, expires: number) {
    for (const [loadKey, load] of catalogues) {
      if (load.thread !== thread) continue;
      clearTimeout(load.expiry);
      /** Release the extended catalogue when the new deadline passes. */
      function expired() { drop({ loadKey }); }
      const deadline = Math.max(expires, approvals.until(thread));
      load.expiry = setTimeout(expired, Math.max(0, deadline - Date.now()));
      load.expiry.unref();
    }
  }

  /** Wait for Codex to discover the tools required for this load. */
  async function discovered(input: JsonObject) {
    const key = input['loadKey'];
    if (typeof key !== 'string') throw new Error('Missing tool list address');
    const deadline = Date.now() + discoveryWaitMs;
    while (Date.now() < deadline) {
      const load = catalogues.get(key);
      if (!load) throw new Error('Unknown tool list');
      if (load.listed.size === load.servers.size) return;
      await pause(discoveryPollMs);
    }
    throw new Error('Tools were not discovered');
  }

  /** Close pending approvals for this thread and turn. */
  function endTurnHolds(thread: string, turnId: string) {
    const grant = grants.get(thread);
    if (!grant || grant.turnId === turnId) approvals.endThread(thread);
  }

  /** Remove the thread binding and end its pending calls. */
  function dropThread(thread: string, turnId: string) {
    endTurnHolds(thread, turnId);
    requests.drop(turnId);
    for (const [loadKey, load] of catalogues) {
      if (load.thread === thread && load.turnId === turnId) drop({ loadKey });
    }
  }

  /** Forget tool access for every thread on this turn. */
  function dropTurn(turnId: string) {
    for (const [loadKey, load] of catalogues) {
      if (load.turnId === turnId) drop({ loadKey });
    }
    requests.drop(turnId);
  }

  /** Check the active private thread before continuing its tool request. */
  function checkPrivateThread(thread: string, turnId: string) {
    for (const load of catalogues.values()) {
      if (load.thread === thread && (!load.restricted || load.turnId !== turnId)) {
        throw new Error('Private caller refused');
      }
    }
  }

  /** Only resolve a server from the current catalogue while its turn is still allowed. */
  function activeServer(url: string | undefined, permits: (turnId: string) => boolean)
  {
    const match = /^\/mcp\/([a-f0-9]{32})\/(oc_[a-f0-9]{10})$/u.exec(url ?? missingPath);
    if (!match)
      return;

    const [, loadKey, serverKey] = match;
    if (!loadKey || !serverKey)
      return;

    const load = catalogues.get(loadKey);
    if (!load || current.get(load.owner) !== loadKey)
      return;

    const server = load.servers.get(serverKey);
    if (!server || !permits(load.turnId))
      return;

    return { server, load, serverKey };
  }

  /** Answer discovery locally and forward authorised tool calls. */
  async function handle(incoming: IncomingMessage, response: ServerResponse,
    permits: (turnId: string, thread?: string) => boolean = allowTurn) {
    const { call, id, raw } = await readRequest(incoming);
    const method = call['method'];
    const params = jsonObject(call['params']);
    const metadata = jsonObject(params['_meta']);
    requireStateless(incoming, method, metadata);
    const active = activeServer(incoming.url, permits);
    if (!active) {
      const error = { code: -32602, message: 'Unknown tool list' };
      json(response, { jsonrpc: rpcVersion, id, error });
      return;
    }
    const { server, load, serverKey } = active;
    if (method === McpMethod.Discover) {
      const serverInfo = discoveryInfo(server);
      const result = { resultType: completeDiscovery, supportedVersions: [VERSION],
        capabilities: { tools: {} }, serverInfo, ttlMs: discoveryTtlMs, cacheScope: privateCache };
      json(response, { jsonrpc: rpcVersion, id, result });
      return;
    }
    if (method === McpMethod.List) {
      load.listed.add(serverKey);
      const tools = server.definitions.map(toolDefinition);
      json(response, { jsonrpc: rpcVersion, id, result: { tools } });
      return;
    }
    if (incoming.headers['mcp-name'] !== params['name']) throw new Error('Tool name mismatch');
    const suppliedThread = metadata['threadId'];
    if (typeof suppliedThread !== 'string') {
      toolError(response, id, UNAVAILABLE);
      return;
    }
    const thread = suppliedThread;
    const grant = liveCallGrant(load, server, thread, params['name'], grants, permits);
    if (!grant) {
      toolError(response, id, UNAVAILABLE);
      return;
    }
    const boundGrant = grant;
    const boundLoad = load;
    const boundServer = server;
    /** Keep the original request available while its user decides. */
    function hold(approvalId: string) {
      let ownedRequest: RetainedRequest | undefined;
      /** Complete the held response with a tool error. */
      function answer(text: string) { toolError(response, id, text); }
      /** Submit the held call only while this response still owns it. */
      async function send(expected?: RetainedRequest) {
        const renewed = liveCallGrant(boundLoad, boundServer, thread, params['name'],
          grants, permits);
        if (!permits(boundLoad.turnId)) {
          answer(UNAVAILABLE);
          return;
        }
        if (!renewed) { answer(UNAVAILABLE); return; }
        const liveGrant = renewed;
        if (expected && (liveGrant.computerId !== expected.computerId ||
            liveGrant.generation !== expected.generation)) {
          answer(UNAVAILABLE);
          return;
        }
        /** Retain the original request when a failed attempt may be retried. */
        function keepFailedAttempt() {
          if (!liveGrant.computerId || !liveGrant.generation ||
              !Number.isSafeInteger(liveGrant.generation)) return false;
          const toolName = params['name'];
          const callId = metadata['callId'];
          if (typeof toolName !== 'string' || boundServer.modes[toolName] !== ToolMode.Ask) {
            return false;
          }
          if (typeof callId !== 'string' || !callId || callId.length > 200) return false;
          const request: RetainedRequest = { raw, approvalId, callId,
            turnId: boundLoad.turnId, conversationId: boundLoad.conversation,
            computerId: liveGrant.computerId, generation: liveGrant.generation,
            serverId: boundServer.serverId, connectionId: boundServer.connectionId,
            toolName, thread };
          if (retained.has(approvalId) || retained.size >= MAX_RETAINED_CALLS ||
            retainedBytes + raw.length > MAX_RETAINED_BYTES) return false;
          retained.set(approvalId, request);
          retainedBytes += raw.length;
          ownedRequest = request;
          return true;
        }
        const body = expected?.raw ?? raw;
        return forward(incoming, response, gateway, boundServer, liveGrant, thread,
          id, body, requests, undefined, approvalId, keepFailedAttempt);
      }
      /** Retry the approved request using the retained bytes. */
      function retry() {
        // Send only while the original response still owns its retained bytes.
        if (!ownedRequest || retained.get(approvalId) !== ownedRequest ||
            response.destroyed || response.writableEnded) {
          answer(UNAVAILABLE);
          return Promise.resolve();
        }
        return send(ownedRequest);
      }
      /** Discard retained input when its original caller disconnects. */
      function disconnected() {
        if (ownedRequest) deleteRetained(approvalId, ownedRequest);
        if (!response.writableEnded) approvals.endThread(thread);
      }
      response.once('close', disconnected);
      const held = { approvalId, thread, send, retry, answer };
      approvals.add(held);
      // Keep the list until this hold ends, even if its turn pass expires first.
      extendThread(thread, boundGrant.expires);
    }
    trackPrivateResponse(boundLoad, response);
    await forward(incoming, response, gateway, server, grant, thread, id, raw,
      requests, hold);
  }
  return { catalogue, drop, dropTurn, dropThread, extendThread, discovered, handle,
    retainedCall,
    checkPrivateThread,
    /** Report whether private calls still need the proxy. */
    get hasHeldPrivateCall() { return heldPrivateCalls > 0; },
    /** Count all registered catalogues. */
    get size() { return catalogues.size; },
    /** Count active catalogue bindings. */
    get currentSize() { return current.size; } };
}

/** Allow ordinary calls that require no extra private turn check. */
function allowTurn() { return true; }

/** Read the identity needed to associate a catalogue with its load. */
function catalogueBinding(input: ToolCatalogue | JsonObject) {
  const key = input['loadKey'];
  if (typeof key !== 'string' || !/^[a-f0-9]{32}$/u.test(key)) {
    throw new Error('Invalid tool list address');
  }
  const conversation = input['conversation'];
  const turnId = input['turnId'];
  const thread = input['thread'];
  if (typeof turnId !== 'string' || !turnId || turnId.length > 200
    || typeof conversation !== 'string' || !conversation || conversation.length > 200
    || (thread !== undefined && (typeof thread !== 'string' || !thread || thread.length > 200))) {
    throw new Error('Invalid tool list binding');
  }
  return { key, conversation, thread, turnId };
}

/** Reject stateful requests on the stateless tool connection. */
function requireStateless(incoming: IncomingMessage, method: JsonValue | undefined,
  metadata: JsonObject) {
  if (incoming.method !== 'POST' || incoming.headers['mcp-session-id'] !== undefined
    || incoming.headers['mcp-protocol-version'] !== VERSION
    || metadata['io.modelcontextprotocol/protocolVersion'] !== VERSION
    || incoming.headers['mcp-method'] !== method
    || typeof method !== 'string' || !supportedMethods.has(method)) {
    throw new Error('Invalid MCP request');
  }
}

/** Require a live grant for this tool call. */
function liveCallGrant(load: Catalogue, server: ToolServer, thread: string,
  name: JsonValue | undefined, grants: Map<string, ProxyGrant>,
  permits: (turnId: string, thread?: string) => boolean) {
  const grant = grants.get(thread);
  // Bind calls to the load as well as the signed turn. Discovery cannot identify a thread.
  if (!grant || Date.now() >= grant.expires || load.thread !== thread
    || (load.restricted && grant.turnId !== load.turnId)
    || grant.conversation !== load.conversation || !listsTool(server, name)) return undefined;
  // Check the pass being sent, including when approval renews an ordinary turn's pass.
  if (!permits(grant.turnId, thread))
    return undefined;
  return grant;
}

/** Find an admitted definition by the tool name. */
function offeredTool(text: string)
{
  const definition = jsonObject(JSON.parse(text));
  const name = definition['name'];
  if (typeof name !== 'string' || !name || name.length > 200) {
    throw new Error('Invalid tool definition');
  }
  return { definition, name };
}

/** Return the complete definition including any fields supplied by the tool server. */
function toolDefinition(text: string)
{
  const offered = offeredTool(text);
  return offered.definition;
}

/** Require a listed tool that either runs directly or waits for approval. */
function canRequestTool(server: ToolServer, name: string)
{
  const mode = server.modes[name];
  return mode === ToolMode.Allow || mode === ToolMode.Ask;
}

/** Check whether the server lists the requested tool. */
function listsTool(server: ToolServer, name: JsonValue | undefined) {
  for (const text of server.definitions) {
    const offered = offeredTool(text);
    if (offered.name === name && canRequestTool(server, name))
      return true;
  }
  return false;
}

/** Read the bounded request and validate its message shape. */
async function readRequest(incoming: IncomingMessage) {
  const chunks: Buffer[] = [];
  let length = 0;
  const stream: AsyncIterable<Uint8Array | string> = incoming;
  for await (const chunk of stream) {
    if (!Buffer.isBuffer(chunk)) throw new Error('Expected bytes');
    length += chunk.length;
    if (length > MAX_REQUEST_BYTES) throw new Error('MCP request too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks);
  const text = raw.toString('utf8');
  const call = jsonObject(JSON.parse(text));
  const id = call['id'];
  if (call['jsonrpc'] !== rpcVersion || id === undefined)
    throw new Error('Expected JSON-RPC request');
  return { call, id, raw };
}

/** Reply to the original tool invocation with an error. */
function toolError(response: ServerResponse, id: JsonValue, text: string) {
  if (response.destroyed || response.writableEnded || response.headersSent) return;
  const result = { content: [{ type: textContent, text }], isError: true };
  json(response, { jsonrpc: rpcVersion, id, result });
}

/** Choose a safe refusal message for Codex. */
function refusalText(raw: Buffer) {
  try {
    const text = raw.toString('utf8');
    const body = jsonObject(JSON.parse(text));
    const reason = body['reason'] ?? body['error'];
    if (typeof reason === 'string' && reason.length <= maximumReasonLength) {
      return `OpenCrane refused this tool call (${reason}). Nothing was sent to the tool.`;
    }
  } catch {
    // Keep an unreadable refusal distinct from a confirmed tool result.
  }
  return 'OpenCrane refused this tool call. Nothing was sent to the tool.';
}

/** Forward one tool request using the current turn credentials. */
function forward(incoming: IncomingMessage, response: ServerResponse, gateway: string,
  server: ToolServer, grant: ProxyGrant, thread: string, id: JsonValue, raw: Buffer,
  requests: ReturnType<typeof proxyRequests>,
  hold?: (approvalId: string) => void, approvalId?: string,
  keepFailedAttempt?: () => boolean) {
  /** Open the request to the gateway. */
  function send(resolve: (outcome?: typeof retainForRetry) => void) {
    let settled = false;
    /** Close the request on a forwarding failure. */
    function failed() {
      if (settled) return;
      settled = true;
      toolError(response, id, UNCONFIRMED);
      resolve();
    }
    /** Read the gateway reply and handle any pending approval. */
    function receive(upstream: IncomingMessage) {
      const chunks: Buffer[] = [];
      let length = 0;
      /** Collect the bounded response bytes. */
      function collect(chunk: Buffer) {
        length += chunk.length;
        if (length > MAX_REQUEST_BYTES) {
          failed();
          upstream.destroy();
          return;
        }
        chunks.push(chunk);
      }
      /** Complete the original request or retain it for approval. */
      function end() {
        if (settled) return;
        settled = true;
        if (response.destroyed || response.writableEnded) {
          resolve();
          return;
        }
        const bytes = Buffer.concat(chunks);
        if (upstream.statusCode === 200) {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(bytes);
        } else if ((upstream.statusCode === 402 || upstream.statusCode === 403)
          && hasGatewayRefusalMarker(upstream)) {
          const approvalId = requestedApproval(upstream.statusCode, bytes);
          if (hold && approvalId) hold(approvalId);
          else toolError(response, id, refusalText(bytes));
        } else if (upstream.statusCode === 503 && keepFailedAttempt) {
          if (keepFailedAttempt()) {
            resolve(retainForRetry);
            return;
          }
          toolError(response, id, UNCONFIRMED);
        } else toolError(response, id, UNCONFIRMED);
        resolve();
      }
      upstream.on('data', collect);
      upstream.on('end', end);
      upstream.on('error', failed);
    }
    const headers = { authorization: `Bearer ${grant.computer}`, 'x-turn-token': grant.token,
      'session-id': thread, 'content-type': 'application/json', accept: 'application/json',
      'mcp-protocol-version': VERSION, 'mcp-method': McpMethod.Call,
      'mcp-name': String(incoming.headers['mcp-name']),
      'x-opencrane-approval-id': approvalId ?? noApproval,
      'x-opencrane-tool-mode': server.modes[String(incoming.headers['mcp-name'])] };
    const path = `/mcp/${server.serverId}/${server.connectionId}`;
    const outgoing = request(`${gateway}${path}`, { method: 'POST', headers }, receive);
    /** Cancel an overdue gateway call. */
    function timedOut() { outgoing.destroy(); }
    requests.track(grant.turnId, outgoing, response);
    outgoing.setTimeout(gatewayTimeoutMs, timedOut);
    outgoing.on('error', failed);
    // Preserve number text and every metadata field reviewed by the decision service.
    outgoing.end(raw);
  }
  return new Promise<void | typeof retainForRetry>(send);
}

/** Read the approval identity from a request for confirmation. */
function requestedApproval(status: number | undefined, bytes: Buffer) {
  if (status !== 403) return undefined;
  try {
    const text = bytes.toString('utf8');
    const body = jsonObject(JSON.parse(text));
    const approvalId = body['approvalId'];
    if (body['reason'] === approvalRequested && typeof approvalId === 'string'
      && /^[a-f0-9]{64}$/u.test(approvalId))
      return approvalId;
  } catch {
    // Refuse unreadable decisions without keeping a call open.
  }
  return undefined;
}

/** Describe the server that supplied a discovered catalogue. */
function discoveryInfo(server: ToolServer) {
  return server.serverInfo ?? { name: 'OpenCrane reviewed tools', version: '1' };
}

/** Attach the discovered catalogue to the authorised thread. */
function bindCatalogue(previous: Catalogue, turnId: string, conversation: string,
  servers: Map<string, ToolServer>, thread: string | undefined, restricted: boolean) {
  if (previous.turnId !== turnId || previous.conversation !== conversation
    || previous.restricted !== restricted
    || (restricted && previous.thread !== undefined && previous.thread !== thread)
    || JSON.stringify([...previous.servers]) !== JSON.stringify([...servers])) {
    throw new Error('Tool list address was reused');
  }
  if (typeof thread === 'string') previous.thread = thread;
}
