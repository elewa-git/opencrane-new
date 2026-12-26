/** @file Register admitted tools and verify their turn, thread and grant at each use. */
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

import { ToolMode } from '@opencrane/events-tools-catalogue/modes';

import { jsonObject } from '../../json/message.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import type { approvalHolds } from '../../turns/approval-holds.ts';
import { parseTools } from '../../turns/input/turn-frame.ts';
import type { ToolServer } from '../../turns/input/turn-frame.types.ts';
import type { ToolCatalogue } from '../../turns/threads/thread-loads.types.ts';
import type { proxyRequests } from '../proxy-requests.ts';
import type { Catalogue, CatalogueBinding, ProxyGrant, ToolSelection } from './proxy.types.ts';

const missingPath = '';
const discoveryWaitMs = 10_000;
const discoveryPollMs = 20;
const abandonedCatalogueMs = 120_000;
const maximumCatalogues = 64;
/** Limit the identifiers that associate a tool, thread and pending approval. */
export const maximumIdentifierLength = 200;

/** Own only the current catalogue for each conversation or private turn. */
export class ToolCatalogues
{
  private readonly catalogues = new Map<string, Catalogue>();
  private readonly current = new Map<string, string>();
  private readonly grants: Map<string, ProxyGrant>;
  private readonly approvals: ReturnType<typeof approvalHolds>;
  private readonly requests: ReturnType<typeof proxyRequests>;

  /** Release outgoing calls and approval holds when their catalogue is removed. */
  constructor(
    grants: Map<string, ProxyGrant>,
    approvals: ReturnType<typeof approvalHolds>,
    requests: ReturnType<typeof proxyRequests>,
  )
  {
    this.grants = grants;
    this.approvals = approvals;
    this.requests = requests;
  }

  /** Count registered catalogues, including those awaiting discovery. */
  get size()
  {
    return this.catalogues.size;
  }

  /** Count the bindings that are still current. */
  get currentSize()
  {
    return this.current.size;
  }

  /** Register the admitted servers for one bounded tool discovery. */
  catalogue(input: ToolCatalogue | JsonObject, restricted = false)
  {
    const binding = catalogueBinding(input);
    const { key, conversation, thread, turnId } = binding;
    const owner = JSON.stringify([restricted, restricted ? turnId : conversation]);
    const tools = parseTools(input['tools']);
    const servers = new Map<string, ToolServer>();
    for (const server of tools) {
      if (servers.has(server.key))
        throw new Error('Repeated server key');
      for (const text of server.definitions) {
        const { name } = offeredTool(text);
        if (!canRequestTool(server, name)) {
          throw new Error('Tool is not offered');
        }
      }
      servers.set(server.key, server);
    }
    const previous = this.catalogues.get(key);
    if (previous) {
      bindCatalogue(previous, binding, servers, restricted);
      return;
    }
    const oldKey = this.current.get(owner);
    if (oldKey)
      this.drop({ loadKey: oldKey });
    // Refuse more work rather than keep abandoned lists without a memory limit.
    if (this.catalogues.size >= maximumCatalogues)
      throw new Error('Too many tool lists');
    /** Remove a catalogue that was abandoned during setup. */
    const expired = this.drop.bind(this, { loadKey: key });
    // Remove abandoned registrations even if the bridge cannot reach its control socket.
    const expiry = setTimeout(expired, abandonedCatalogueMs);
    expiry.unref();
    const entry: Catalogue = { turnId, conversation, restricted, owner,
      servers, listed: new Set(), expiry };
    if (typeof thread === 'string')
      entry.thread = thread;
    this.catalogues.set(key, entry);
    this.current.set(owner, key);
  }

  /** Release a catalogue and its expiry timer. */
  drop(input: JsonObject)
  {
    if (typeof input['loadKey'] !== 'string')
      throw new Error('Missing tool list address');
    const loadKey = input['loadKey'];
    const load = this.catalogues.get(loadKey);
    if (load?.thread) {
      this.endTurnHolds(load.thread, load.turnId);
      this.requests.drop(load.turnId);
    }
    if (load)
      clearTimeout(load.expiry);
    this.catalogues.delete(loadKey);
    if (load && this.current.get(load.owner) === loadKey)
      this.current.delete(load.owner);
  }

  /** Extend expiry for the catalogues still attached to a thread. */
  extendThread(thread: string, expires: number)
  {
    for (const [loadKey, load] of this.catalogues) {
      if (load.thread !== thread)
        continue;
      clearTimeout(load.expiry);
      /** Release the extended catalogue when the new deadline passes. */
      const expired = this.drop.bind(this, { loadKey });
      const deadline = Math.max(expires, this.approvals.until(thread));
      load.expiry = setTimeout(expired, Math.max(0, deadline - Date.now()));
      load.expiry.unref();
    }
  }

  /** Wait for Codex to discover the tools required for this load. */
  async discovered(input: JsonObject)
  {
    const key = input['loadKey'];
    if (typeof key !== 'string')
      throw new Error('Missing tool list address');
    const deadline = Date.now() + discoveryWaitMs;
    while (Date.now() < deadline) {
      const load = this.catalogues.get(key);
      if (!load)
        throw new Error('Unknown tool list');
      if (load.listed.size === load.servers.size)
        return;
      await pause(discoveryPollMs);
    }
    throw new Error('Tools were not discovered');
  }

  /** Close pending approvals for this thread and turn. */
  private endTurnHolds(thread: string, turnId: string)
  {
    const grant = this.grants.get(thread);
    if (!grant || grant.turnId === turnId)
      this.approvals.endThread(thread);
  }

  /** Remove the thread binding and end its pending calls. */
  dropThread(thread: string, turnId: string)
  {
    this.endTurnHolds(thread, turnId);
    this.requests.drop(turnId);
    for (const [loadKey, load] of this.catalogues) {
      if (load.thread === thread && load.turnId === turnId)
        this.drop({ loadKey });
    }
  }

  /** Forget tool access for every thread on this turn. */
  dropTurn(turnId: string)
  {
    for (const [loadKey, load] of this.catalogues) {
      if (load.turnId === turnId)
        this.drop({ loadKey });
    }
    this.requests.drop(turnId);
  }

  /** Check the active private thread before continuing its tool request. */
  checkPrivateThread(thread: string, turnId: string)
  {
    for (const load of this.catalogues.values()) {
      if (load.thread === thread && (!load.restricted || load.turnId !== turnId)) {
        throw new Error('Private caller refused');
      }
    }
  }

  /** Only resolve a server from the current catalogue while its turn is still allowed. */
  activeServer(url: string | undefined, permits: (turnId: string) => boolean)
  {
    const match = /^\/mcp\/([a-f0-9]{32})\/(oc_[a-f0-9]{10})$/u.exec(url ?? missingPath);
    if (!match)
      return;

    const [, loadKey, serverKey] = match;
    if (!loadKey || !serverKey)
      return;

    const load = this.catalogues.get(loadKey);
    if (!load || this.current.get(load.owner) !== loadKey)
      return;

    const server = load.servers.get(serverKey);
    if (!server || !permits(load.turnId))
      return;

    return { server, load, serverKey };
  }
}

/** Read the identity needed to associate a catalogue with its load. */
function catalogueBinding(input: ToolCatalogue | JsonObject): CatalogueBinding
{
  const key = input['loadKey'];
  if (typeof key !== 'string' || !/^[a-f0-9]{32}$/u.test(key)) {
    throw new Error('Invalid tool list address');
  }
  const conversation = input['conversation'];
  const turnId = input['turnId'];
  const thread = input['thread'];
  if (typeof turnId !== 'string' || !turnId || turnId.length > maximumIdentifierLength
    || typeof conversation !== 'string' || !conversation || conversation.length > maximumIdentifierLength
    || (thread !== undefined && (typeof thread !== 'string' || !thread || thread.length > maximumIdentifierLength))) {
    throw new Error('Invalid tool list binding');
  }
  return { key, conversation, thread, turnId };
}

/** Require a live grant for this tool call. */
export function liveCallGrant(
  selection: ToolSelection,
  grants: Map<string, ProxyGrant>,
  permits: (turnId: string, thread?: string) => boolean,
)
{
  const { load, server, thread, name } = selection;
  const grant = grants.get(thread);
  // Bind calls to the load as well as the signed turn. Discovery cannot identify a thread.
  if (!grant || Date.now() >= grant.expires || load.thread !== thread
    || (load.restricted && grant.turnId !== load.turnId)
    || grant.conversation !== load.conversation || !listsTool(server, name))
    return undefined;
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
  if (typeof name !== 'string' || !name || name.length > maximumIdentifierLength) {
    throw new Error('Invalid tool definition');
  }
  return { definition, name };
}

/** Return the complete definition including any fields supplied by the tool server. */
export function toolDefinition(text: string)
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
function listsTool(server: ToolServer, name: JsonValue | undefined)
{
  for (const text of server.definitions) {
    const offered = offeredTool(text);
    if (offered.name === name && canRequestTool(server, name))
      return true;
  }
  return false;
}

/** Describe the server that supplied a discovered catalogue. */
export function discoveryInfo(server: ToolServer)
{
  return server.serverInfo ?? { name: 'OpenCrane reviewed tools', version: '1' };
}

/** Preserve server and mode order when checking a second registration at the same address. */
function orderedServers(servers: Map<string, ToolServer>)
{
  return Array.from(servers.values(), orderedServer);
}

/** Compare permission entries in the order in which they were admitted. */
function orderedServer(server: ToolServer)
{
  const modes = Object.entries(server.modes);
  return { ...server, modes };
}

/** Attach the discovered catalogue to the authorised thread. */
function bindCatalogue(
  previous: Catalogue,
  binding: CatalogueBinding,
  servers: Map<string, ToolServer>,
  restricted: boolean,
)
{
  const { conversation, thread, turnId } = binding;
  if (previous.turnId !== turnId || previous.conversation !== conversation
    || previous.restricted !== restricted
    || (restricted && previous.thread !== undefined && previous.thread !== thread)
    || !isDeepStrictEqual(orderedServers(previous.servers), orderedServers(servers))) {
    throw new Error('Tool list address was reused');
  }
  if (typeof thread === 'string')
    previous.thread = thread;
}
