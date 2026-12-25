/**
 * @file Serve the admitted tool catalogue to Codex and pass authorised calls through the gateway.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

import { ToolMode } from '@opencrane/events-tools-catalogue/modes';

import { json } from '../codex/http.ts';
import { jsonObject } from '../json/message.ts';
import type { approvalHolds } from '../turns/approval-holds.ts';
import { proxyRequests } from './proxy-requests.ts';
import {
  ToolCatalogues, discoveryInfo, liveCallGrant, maximumIdentifierLength, toolDefinition,
} from './tools/catalogues.ts';
import { forward } from './tools/forward.ts';
import { McpMethod, VERSION, readRequest, requireStateless, rpcVersion, toolError } from './tools/messages.ts';
import type {
  Catalogue, PendingTool, ProxyGrant, RetainedCallSignal, RetainedRequest,
} from './tools/proxy.types.ts';

const completeDiscovery = 'complete';
const privateCache = 'private';
const discoveryTtlMs = 60_000;
const maximumSignalLifetimeMs = 5_000;
const MAX_RETAINED_CALLS = 16;
const MAX_RETAINED_BYTES = 8 * 1024 * 1024;
const UNAVAILABLE = 'This tool is not available in this conversation. Nothing was sent.';

/** Hold original bytes only while the caller can still use its approval. */
class PendingCalls
{
  private readonly retained = new Map<string, RetainedRequest>();
  private retainedBytes = 0;
  private heldPrivateCalls = 0;
  private readonly grants: Map<string, ProxyGrant>;
  private readonly approvals: ReturnType<typeof approvalHolds>;
  private readonly catalogues: ToolCatalogues;

  /** Use the same live grants and catalogue as the first send. */
  constructor(
    grants: Map<string, ProxyGrant>,
    approvals: ReturnType<typeof approvalHolds>,
    catalogues: ToolCatalogues,
  )
  {
    this.grants = grants;
    this.approvals = approvals;
    this.catalogues = catalogues;
  }

  /** Keep a private response alive until the connection releases it. */
  trackPrivateResponse(load: Catalogue, response: ServerResponse): void
  {
    if (!load.restricted)
      return;
    this.heldPrivateCalls += 1;
    response.once('close', this.releasePrivateResponse.bind(this));
  }

  /** Release the private response exactly once. */
  private releasePrivateResponse(): void
  {
    this.heldPrivateCalls -= 1;
  }

  /** Check whether a private request still needs its connection. */
  get hasHeldPrivateCall()
  {
    return this.heldPrivateCalls > 0;
  }

  /** Remove a retained request only if its original caller still owns it. */
  private deleteRetained(approvalId: string, owner: RetainedRequest)
  {
    if (this.retained.get(approvalId) !== owner)
      return;
    this.retained.delete(approvalId);
    this.retainedBytes -= owner.raw.length;
  }

  /** Describe a held request without exposing the arguments. */
  retainedCall(approvalId: string): RetainedCallSignal | undefined
  {
    const request = this.retained.get(approvalId);
    if (!request || !this.approvals.isRetained(approvalId, request.thread))
      return undefined;
    const holdExpiry = this.approvals.retainedExpiresAt(approvalId, request.thread);
    if (!holdExpiry)
      return undefined;
    const deadline = Math.min(holdExpiry, Date.now() + maximumSignalLifetimeMs);
    const expiresAt = new Date(deadline).toISOString();
    return { approvalId: request.approvalId, callId: request.callId,
      turnId: request.turnId, conversationId: request.conversationId,
      computerId: request.computerId, generation: request.generation,
      serverId: request.serverId, connectionId: request.connectionId,
      toolName: request.toolName, expiresAt };
  }

  /** Keep only an approved Ask call with a valid Computer identity and space for its bytes. */
  private retain(pending: PendingTool, approvalId: string, grant: ProxyGrant)
  {
    const { raw, callId, exchange } = pending;
    const { name, server, thread, load } = exchange.selection;
    if (!grant.computerId || !grant.generation || !Number.isSafeInteger(grant.generation))
      return;
    if (typeof name !== 'string' || server.modes[name] !== ToolMode.Ask)
      return;
    if (typeof callId !== 'string' || !callId || callId.length > maximumIdentifierLength)
      return;
    if (this.retained.has(approvalId) || this.retained.size >= MAX_RETAINED_CALLS ||
        this.retainedBytes + raw.length > MAX_RETAINED_BYTES)
      return;
    const request: RetainedRequest = {
      raw, approvalId, callId, thread, toolName: name,
      turnId: load.turnId, conversationId: load.conversation,
      computerId: grant.computerId, generation: grant.generation,
      serverId: server.serverId, connectionId: server.connectionId,
    };
    this.retained.set(approvalId, request);
    this.retainedBytes += raw.length;
    return request;
  }

  /** Keep a single approval tied to its original client and release it on disconnect. */
  hold(pending: PendingTool, approvalId: string)
  {
    const { exchange, raw, permits, expires } = pending;
    const { id, selection, response } = exchange;
    const { thread, load } = selection;
    const { grants, approvals, retained } = this;
    const retain = this.retain.bind(this);
    const deleteRetained = this.deleteRetained.bind(this);
    let ownedRequest: RetainedRequest | undefined;
    /** Complete the held response with a tool error. */
    function answer(text: string)
    {
      toolError(response, id, text);
    }
    /** Submit the held call only while this response still owns it. */
    async function send(expected?: RetainedRequest)
    {
      const renewed = liveCallGrant(selection, grants, permits);
      if (!permits(load.turnId)) {
        answer(UNAVAILABLE);
        return;
      }
      if (!renewed) {
        answer(UNAVAILABLE);
        return;
      }
      const liveGrant = renewed;
      if (expected && (liveGrant.computerId !== expected.computerId ||
          liveGrant.generation !== expected.generation)) {
        answer(UNAVAILABLE);
        return;
      }

      /** Preserve ownership until an approved retry has used the original request. */
      function keepFailedAttempt(): boolean
      {
        const request = retain(pending, approvalId, liveGrant);
        if (!request)
          return false;
        ownedRequest = request;
        return true;
      }
      const body = expected?.raw ?? raw;
      const approved = { approvalId, keepFailedAttempt };
      return forward(exchange, liveGrant, body, approved);
    }
    /** Retry the approved request using the retained bytes. */
    function retry()
    {
      // Send only while the original response still owns its retained bytes.
      if (!ownedRequest || retained.get(approvalId) !== ownedRequest ||
          response.destroyed || response.writableEnded) {
        answer(UNAVAILABLE);
        return Promise.resolve();
      }
      return send(ownedRequest);
    }
    /** Discard retained input when its original caller disconnects. */
    function disconnected()
    {
      if (ownedRequest)
        deleteRetained(approvalId, ownedRequest);
      if (!response.writableEnded)
        approvals.endThread(thread);
    }
    response.once('close', disconnected);
    const held = { approvalId, thread, send, retry, answer };
    approvals.add(held);
    // Keep the list until this hold ends, even if its turn pass expires first.
    this.catalogues.extendThread(thread, expires);
  }
}

/** Own tool discovery, catalogue lifetimes and requests awaiting approval. */
export function mcpProxy(gateway: string, grants: Map<string, ProxyGrant>,
  approvals: ReturnType<typeof approvalHolds>)
{
  const requests = proxyRequests();
  const catalogues = new ToolCatalogues(grants, approvals, requests);
  const calls = new PendingCalls(grants, approvals, catalogues);

  /** Answer discovery locally and forward authorised tool calls. */
  async function handle(incoming: IncomingMessage, response: ServerResponse,
    permits: (turnId: string, thread?: string) => boolean = allowTurn)
  {
    const { call, id, raw } = await readRequest(incoming);
    const method = call['method'];
    const params = jsonObject(call['params']);
    const metadata = jsonObject(params['_meta']);
    requireStateless(incoming, method, metadata);
    const active = catalogues.activeServer(incoming.url, permits);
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
    if (incoming.headers['mcp-name'] !== params['name'])
      throw new Error('Tool name mismatch');
    const suppliedThread = metadata['threadId'];
    if (typeof suppliedThread !== 'string') {
      toolError(response, id, UNAVAILABLE);
      return;
    }
    const thread = suppliedThread;
    const selection = { load, server, thread, name: params['name'] };
    const grant = liveCallGrant(selection, grants, permits);
    if (!grant) {
      toolError(response, id, UNAVAILABLE);
      return;
    }
    const exchange = { incoming, response, gateway, selection, id, requests };
    const pending = { exchange, raw, permits, expires: grant.expires, callId: metadata['callId'] };
    const hold = calls.hold.bind(calls, pending);
    calls.trackPrivateResponse(load, response);
    await forward(exchange, grant, raw, hold);
  }
  return {
    catalogue: catalogues.catalogue.bind(catalogues),
    drop: catalogues.drop.bind(catalogues),
    dropTurn: catalogues.dropTurn.bind(catalogues),
    dropThread: catalogues.dropThread.bind(catalogues),
    extendThread: catalogues.extendThread.bind(catalogues),
    discovered: catalogues.discovered.bind(catalogues),
    checkPrivateThread: catalogues.checkPrivateThread.bind(catalogues),
    retainedCall: calls.retainedCall.bind(calls),
    handle,
    /** Report whether private calls still need the proxy. */
    get hasHeldPrivateCall()
    {
      return calls.hasHeldPrivateCall;
    },
    /** Count all registered catalogues. */
    get size()
    {
      return catalogues.size;
    },
    /** Count active catalogue bindings. */
    get currentSize()
    {
      return catalogues.currentSize;
    },
  };
}

/** Allow ordinary calls that require no extra private turn check. */
function allowTurn()
{
  return true;
}
