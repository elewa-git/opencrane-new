/** @file Load the right tools and instructions whenever a turn enters a Codex thread. */

import { sha256HexOfJson } from '@opencrane/events/digest';
import { randomBytes } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { record } from '../../codex/http.ts';
import { parseTools, type Turn } from '../input/turn-frame.ts';
import type { privateCallers } from '@opencrane/models/private-callers';
import { modelForTask } from '@opencrane/models/routing';
import { computerSessionConfiguration, computerSessionInstructions } from '../../codex/codex-config.ts';

/** Operations needed to change which conversation is loaded in Codex. */
export interface ThreadLoadDriver {
  /** Select instructions for this admitted turn. */
  instructions?(turn: Turn): ReturnType<typeof computerSessionInstructions>;
  /** Call the connected Codex process. */
  rpc(method: string, params: Record<string, unknown>): Promise<unknown>;
  /** Associate an admitted tool catalogue with this load. */
  catalogue?(loadKey: string, conversation: string, tools: NonNullable<Turn['tools']>,
    thread: string | undefined, turnId: string,
    generations?: { generation: number; inputGeneration: number }): Promise<void>;
  /** Release a previous catalogue after a load ends. */
  dropCatalogue?(loadKey: string): Promise<void>;
  /** Wait for discovery of the admitted tools. */
  discovered?(loadKey: string): Promise<void>;
}

type PrivateGrant = Parameters<ReturnType<typeof privateCallers>['register']>[0] & {
  silo: string;
  requesterId: string;
  assistantId: string;
  computerId: string;
  thread: string;
};

// Supply this binding only from the trusted caller registry and reviewed server assembly.
/** Identity, permissions and connection that must agree for a private load. */
export interface PrivateThreadBinding {
  /** Turn that requested the private session. */
  turnId: string;
  /** Conversation allowed to use this thread. */
  conversation: string;
  /** Active computer generation. */
  generation: number;
  /** Version of the admitted turn input. */
  inputGeneration: number;
  /** Private caller registered for the session. */
  caller: string;
  /** Tools admitted for this private load. */
  tools: NonNullable<Turn['tools']>;
  /** Permission issued for the private caller and thread. */
  grant: PrivateGrant;
  /** Check that the tools still belong to the approved request. */
  checkTools(tools: object, identity: { caller: string; grant: PrivateGrant }): boolean;
  /** Check caller identity and permission for each private operation. */
  authority: Pick<ReturnType<typeof privateCallers>, 'identify' | 'permits' | 'check'>;
  /** Registration that binds the caller to this private thread. */
  registration: ReturnType<ReturnType<typeof privateCallers>['register']>;
  /** Connection dedicated to the private load. */
  session: Pick<ThreadLoadDriver, 'rpc'> & {
    /** Stop the private connection after a failed or withdrawn load. */
    close(): void;
    /** Signal when the private connection has closed. */
    closed: Promise<void>;
    /** Permit the expected Memory server to request consent. */
    allowMemoryConsent?(serverKey: string): void
  };
}

type PrivateThreadSession = Omit<PrivateThreadBinding, 'tools' | 'grant' | 'checkTools'>;

interface PrivateLoad {
  binding?: PrivateThreadBinding;
  owner: PrivateThreadSession;
  response?: Record<string, unknown>;
  approvedIdentity?: string;
  registration: PrivateThreadBinding['registration'];
  session: PrivateThreadBinding['session'];
  loadKey: string;
  turnId: string;
  identity: string;
  tools: string;
  thread?: string;
  ended: boolean;
}

/** Read the identity of the private session owner. */
function privateOwnerIdentity(binding: PrivateThreadSession) {
  return JSON.stringify([binding.turnId, binding.conversation,
    binding.generation, binding.inputGeneration, binding.caller]);
}

/** Check which caller and grant own the loaded thread. */
function privateIdentity(binding: PrivateThreadBinding) {
  return JSON.stringify([privateOwnerIdentity(binding), binding.grant]);
}

/** Require the approved tools for this private turn. */
function privateTools(input: Turn, binding: Pick<PrivateThreadBinding, 'tools'>) {
  const tools = parseTools(input.tools);
  const expected = parseTools(binding.tools);
  const server = tools[0];
  if (tools.length !== 1 || server?.serverId !== 'memory' || server.connectionId !== 'server'
    || server.definitions.length < 1 || server.definitions.length > 4
    || JSON.stringify(tools) !== JSON.stringify(expected)) {
    throw new Error('Private tool list refused');
  }
  const names = ['recall', 'remember', 'correct', 'forget'];
  let previous = -1;
  for (const encoded of server.definitions) {
    const definition = record(JSON.parse(encoded));
    const name = definition['name'];
    const position = typeof name === 'string' ? names.indexOf(name) : -1;
    if (position <= previous || typeof name !== 'string' || server.modes[name] !== 'allow') {
      throw new Error('Private tool list refused');
    }
    previous = position;
  }
  if (Object.keys(server.modes).length !== server.definitions.length) {
    throw new Error('Private tool list refused');
  }
  return tools;
}

/** Validate the private grant before accepting it for this session. */
function checkedPrivateGrant(input: Turn, binding: PrivateThreadBinding) {
  const grant = binding.grant;
  if (!grant || grant.turnId !== binding.turnId || grant.conversation !== binding.conversation
    || grant.generation !== binding.generation || grant.inputGeneration !== binding.inputGeneration
    || grant.requesterId !== input.requesterId || grant.assistantId !== input.assistantId
    || !isThreadId(grant.thread) || binding.registration.caller !== binding.caller) {
    throw new Error('Private binding refused');
  }
  const approvedIdentity = { caller: binding.caller, grant };
  if (!binding.checkTools(binding.tools, approvedIdentity)) {
    throw new Error('Private binding refused');
  }
  return grant;
}

/** Keep cleanup details out of the private load error returned to the caller. */
function ignorePrivateCleanupFailure() { /* Keep upstream errors out of private load failures. */ }

const RELOAD_LIMIT_MS = 10_000;
/** Indicate that Codex could not safely prepare the requested thread. */
export class ThreadLoadFailed extends Error {}

/** Build the tool configuration for this catalogue and load key. */
function threadToolsConfig(tools: Turn['tools'], loadKey: string) {
  const servers: Record<string, unknown> = {};
  for (const server of tools ?? []) {
    servers[server.key] = { url: `http://127.0.0.1:8080/mcp/${loadKey}/${server.key}`,
      bearer_token_env_var: 'PROXY_CALLER_TOKEN', tool_timeout_sec: 1200,
      startup_timeout_sec: 10 };
  }
  return { mcp_servers: servers };
}

/** Choose the admitted session instructions for the thread. */
function threadInstructions(driver: ThreadLoadDriver, input: Turn) {
  const instructions = driver.instructions?.(input) ?? computerSessionInstructions(input);
  const tools = input.tools ?? [];
  const fingerprint = sha256HexOfJson({ tools, instructions });
  return { instructions, fingerprint };
}

/** Combine approved instructions with the loaded tool configuration. */
function instructionToolConfig(tools: Turn['tools'], loadKey: string,
  instructions: ReturnType<typeof computerSessionInstructions>) {
  const toolConfig = threadToolsConfig(tools, loadKey);
  return { ...instructions, ...toolConfig };
}

/** Track which instructions and tool lists belong to each loaded thread. */
export function threadLoads(driver: ThreadLoadDriver, cancelled: ReadonlySet<string> = new Set()) {
  let stopped = false;
  const keys = new Set<string>();
  const loaded = new Map<string, { fingerprint?: string; loadKey: string }>();
  const preparing = new Map<string, string>();
  const privateLoads = new Map<string, PrivateLoad>();

  /** Register a catalogue for the new load before discovery starts. */
  async function register(input: Turn, loadKey: string, thread?: string) {
    if (stopped || cancelled.has(input.id)) throw new Error('Thread loading stopped');
    keys.add(loadKey);
    if (driver.catalogue) {
      await driver.catalogue(loadKey, input.conversationId, input.tools ?? [], thread, input.id);
    } else if (input.tools?.length) throw new Error('Tool catalogue unavailable');
    if (stopped || cancelled.has(input.id)) {
      await drop(loadKey);
      throw new Error('Thread loading stopped');
    }
  }

  /** Release the registration associated with an earlier load. */
  async function drop(loadKey: string) {
    await driver.dropCatalogue?.(loadKey);
    keys.delete(loadKey);
  }

  /** Stop the active load and clear its outstanding work. */
  async function stop() {
    stopped = true;
    const privatePending = [...privateLoads.values()].map(removePrivate);
    const pending = [...keys].map(drop);
    await Promise.all([...privatePending, ...pending]);
  }

  /** Forget cached instructions when a thread is released. */
  async function forget(thread: string) {
    for (const entry of privateLoads.values()) {
      if (entry.thread === thread) await removePrivate(entry);
    }
    const previous = loaded.get(thread);
    loaded.delete(thread);
    if (previous) await drop(previous.loadKey);
  }

  /** Prevent a cancelled turn from completing its load. */
  async function cancel(turnId: string) {
    const entry = privateLoads.get(turnId);
    if (entry) await removePrivate(entry);
    const loadKey = preparing.get(turnId);
    if (loadKey) await drop(loadKey);
  }

  /** Wait for the registered servers to finish tool discovery. */
  async function requireDiscovery(input: Turn, loadKey: string) {
    if (!input.tools?.length) return;
    if (!driver.discovered) throw new Error('Tool discovery unavailable');
    await driver.discovered(loadKey);
  }

  /** Prepare the configuration and identity for a thread load. */
  async function prepare(input: Turn, previousThread: string | undefined,
    startParams: Record<string, unknown>) {
    const { instructions, fingerprint } = threadInstructions(driver, input);
    const previousLoad = previousThread && loaded.get(previousThread);
    if (previousLoad && previousLoad.fingerprint === fingerprint) {
      try {
        const response = await resumeLoadedThread(driver, previousThread);
        await requireDiscovery(input, previousLoad.loadKey);
        return response;
      } catch (error) {
        await forget(previousThread);
        throw error;
      }
    }
    // Unload before resuming: Codex ignores changed identity settings on a loaded thread.
    if (previousThread) await unloadPrevious(previousThread);
    return startLoad(input, previousThread, startParams, fingerprint, instructions);
  }

  /** Unload the previous chat when its tools or instructions changed. */
  async function unloadPrevious(thread: string) {
    const previousLoad = loaded.get(thread);
    // Forget confirmation first: an unload can take effect even when its reply is lost.
    if (previousLoad) delete previousLoad.fingerprint;
    loaded.delete(thread);
    try {
      await unload(driver, thread);
    } finally {
      if (previousLoad) await drop(previousLoad.loadKey);
    }
  }

  /** Release an abandoned catalogue before returning a load failure. */
  async function abandon(loadKey: string, orphanThread: string | undefined) {
    try {
      if (orphanThread) await unload(driver, orphanThread);
    } finally {
      await drop(loadKey);
    }
  }

  /** Begin loading the selected thread into Codex. */
  async function startLoad(input: Turn, previousThread: string | undefined,
    startParams: Record<string, unknown>, fingerprint: string,
    instructions: ReturnType<typeof computerSessionInstructions>) {
    const loadKey = randomBytes(16).toString('hex');
    preparing.set(input.id, loadKey);
    let newThread: string | undefined;
    try {
      await register(input, loadKey, previousThread);
      const config = instructionToolConfig(input.tools, loadKey, instructions);
      let method = 'thread/start';
      let params: Record<string, unknown> = { ...startParams, config };
      if (previousThread) {
        method = 'thread/resume';
        params = { threadId: previousThread, config };
      }
      const response = record(await driver.rpc(method, params));
      const thread = record(response['thread'])['id'];
      if (typeof thread !== 'string' || (previousThread && previousThread !== thread)) {
        throw new Error('Thread load did not match');
      }
      newThread = thread;
      // Bind the address before granting access. Initial discovery has no thread id.
      await register(input, loadKey, thread);
      await requireDiscovery(input, loadKey);
      loaded.set(thread, { fingerprint, loadKey });
      return response;
    } catch (error) {
      // Unsubscribe a newly started thread when its binding or discovery fails.
      let orphanThread: string | undefined;
      if (!previousThread) orphanThread = newThread;
      await abandon(loadKey, orphanThread);
      throw error;
    } finally {
      preparing.delete(input.id);
    }
  }

  /** Reuse a matching thread or replace its configuration before the turn starts. */
  async function load(input: Turn, previousThread: string | undefined,
    startParams: Record<string, unknown>) {
    try {
      const configuration = computerSessionConfiguration(input);
      if (configuration.process !== 'persistent_thread') {
        throw new Error('Private binding required');
      }
      return await prepare(input, previousThread, startParams);
    } catch (error) {
      throw new ThreadLoadFailed('Tools could not be reloaded', { cause: error });
    }
  }
  /** Require the expected owner of an isolated thread. */
  function checkPrivateOwner(entry: PrivateLoad, input: Turn,
    owner: PrivateThreadSession = entry.owner) {
    if (stopped || entry.ended || cancelled.has(entry.turnId)
      || privateLoads.get(entry.turnId) !== entry
      || privateOwnerIdentity(owner) !== entry.identity
      || owner.registration !== entry.registration || owner.session !== entry.session
      || owner.registration.caller !== owner.caller
      || input.executionMode !== 'restricted' || input.id !== owner.turnId
      || input.conversationId !== owner.conversation) {
      throw new Error('Private binding refused');
    }
  }

  /** Recheck the private caller and tools before using the session. */
  function checkPrivate(entry: PrivateLoad, input: Turn) {
    const binding = entry.binding;
    if (!binding) throw new Error('Private binding refused');
    checkPrivateOwner(entry, input, binding);
    if (privateIdentity(binding) !== entry.approvedIdentity
      || JSON.stringify(privateTools(input, binding)) !== entry.tools) {
      throw new Error('Private binding refused');
    }
    const thread = record(entry.response?.['thread']);
    if (thread['id'] !== entry.thread || !isEphemeralThread(thread)) {
      throw new Error('Private thread refused');
    }
    const grant = checkedPrivateGrant(input, binding);
    const callerTurn = binding.authority.identify(`Bearer ${binding.caller}`);
    const identity = { turnId: binding.turnId, conversation: binding.conversation,
      generation: binding.generation, inputGeneration: binding.inputGeneration,
      thread: grant.thread };
    if (callerTurn !== entry.turnId || grant.thread !== entry.thread
      || !binding.authority.permits(callerTurn, entry.turnId, grant.thread)
      || !binding.authority.check(identity)) throw new Error('Private binding refused');
  }

  /** Record a private load against its caller. */
  async function registerPrivate(entry: PrivateLoad, input: Turn) {
    checkPrivate(entry, input);
    if (!driver.catalogue || !driver.dropCatalogue) {
      throw new Error('Private catalogue unavailable');
    }
    const tools = parseTools(JSON.parse(entry.tools));
    const generations = { generation: entry.owner.generation,
      inputGeneration: entry.owner.inputGeneration };
    await driver.catalogue(entry.loadKey, input.conversationId, tools,
      entry.thread, entry.turnId, generations);
    checkPrivate(entry, input);
  }

  /** Release a private session that will no longer be used. */
  async function abandonPrivate(entry: PrivateLoad) {
    try {
      await drop(entry.loadKey);
    } finally {
      try {
        if (entry.thread) await unload(entry.session, entry.thread);
      } finally {
        entry.session.close();
      }
    }
  }

  /** Remove the matching private load from active tracking. */
  async function removePrivate(entry: PrivateLoad) {
    if (entry.ended) return;
    // Revoke the caller before waiting for catalogue removal or native cleanup.
    entry.ended = true;
    entry.registration.close();
    privateLoads.delete(entry.turnId);
    try {
      await abandonPrivate(entry);
    } catch {
      throw new ThreadLoadFailed('Private tools could not be unloaded');
    }
  }

  /** Close private work and return a safe load error. */
  async function failPrivate(entry: PrivateLoad): Promise<never> {
    // Drop again if cancellation overtook a native reply or catalogue registration.
    if (entry.ended) await abandonPrivate(entry).catch(ignorePrivateCleanupFailure);
    else await removePrivate(entry).catch(ignorePrivateCleanupFailure);
    throw new ThreadLoadFailed('Private tools could not be loaded');
  }

  /** Verify that a new private load still belongs to its original caller. */
  function checkPrivateStart(entry: PrivateLoad, input: Turn) {
    checkPrivateOwner(entry, input);
    const owner = entry.owner;
    const callerTurn = owner.authority.identify(`Bearer ${owner.caller}`);
    const identity = { turnId: owner.turnId, conversation: owner.conversation,
      generation: owner.generation, inputGeneration: owner.inputGeneration, thread: entry.thread };
    if (callerTurn !== owner.turnId || !owner.authority.check(identity)) {
      throw new Error('Private binding refused');
    }
  }

  /** Start a private thread with its checked owner. */
  async function startPrivate(input: Turn, owner: PrivateThreadSession) {
    if (stopped || privateLoads.has(input.id) || owner.registration.caller !== owner.caller) {
      throw new ThreadLoadFailed('Private tools could not be loaded');
    }
    const entry: PrivateLoad = { owner, registration: owner.registration,
      session: owner.session, loadKey: randomBytes(16).toString('hex'),
      turnId: input.id, identity: privateOwnerIdentity(owner),
      tools: JSON.stringify(parseTools(input.tools)), ended: false };
    privateLoads.set(input.id, entry);
    /** Forget the private load when its connection ends. */
    function closed() {
      void removePrivate(entry).catch(ignorePrivateCleanupFailure);
    }
    void entry.session.closed.then(closed, closed);
    try {
      checkPrivateStart(entry, input);
      const proposed = { tools: parseTools(input.tools) };
      const tools = privateTools(input, proposed);
      const config = threadToolsConfig(tools, entry.loadKey);
      const params = { model: modelForTask(input.taskKind), approvalPolicy: 'never',
        sandbox: 'read-only', ephemeral: true, environments: [], config };
      const response = record(await entry.session.rpc('thread/start', params));
      const thread = record(response['thread']);
      if (isThreadId(thread['id'])) entry.thread = thread['id'];
      if (!entry.thread || !isEphemeralThread(thread)) throw new Error('Private thread refused');
      // Confirm the returned id even when the session has already bound its caller.
      entry.registration.bind(entry.thread);
      checkPrivateStart(entry, input);
      entry.response = response;
      return response;
    } catch {
      return failPrivate(entry);
    }
  }

  /** Install the reviewed tools in the private session. */
  async function loadPrivate(input: Turn, binding: PrivateThreadBinding) {
    const entry = privateLoads.get(input.id);
    if (!entry || entry.binding || !entry.response
      || binding.registration !== entry.registration || binding.session !== entry.session) {
      throw new ThreadLoadFailed('Private tools could not be loaded');
    }
    entry.binding = binding;
    entry.approvedIdentity = privateIdentity(binding);
    try {
      await registerPrivate(entry, input);
      // Retry discovery only after the real native id has been recorded and approved.
      // Requests made during thread/start cannot read a catalogue that does not yet exist.
      await entry.session.rpc('config/mcpServer/reload', {});
      checkPrivate(entry, input);
      const params = { threadId: entry.thread };
      await entry.session.rpc('mcpServerStatus/list', params);
      checkPrivate(entry, input);
      if (!driver.discovered) throw new Error('Private discovery unavailable');
      await beforeDeadline(driver.discovered(entry.loadKey), Date.now() + RELOAD_LIMIT_MS);
      checkPrivate(entry, input);
      if (record(entry.response['thread'])['id'] !== entry.thread) {
        throw new Error('Private thread refused');
      }
      return entry.response;
    } catch {
      return failPrivate(entry);
    }
  }

  /** Check whether loading work has stopped. */
  async function quiet() {
    const params = {};
    const result = record(await driver.rpc('thread/loaded/list', params));
    const threads = result['data'];
    if (!Array.isArray(threads) || !threads.every(isThreadId) || result['nextCursor']) {
      throw new Error('Loaded threads could not be checked');
    }
    for (const thread of threads) {
      await forget(thread);
      await unload(driver, thread);
    }
    const remaining = record(await driver.rpc('thread/loaded/list', params));
    if (!Array.isArray(remaining['data']) || remaining['data'].length || remaining['nextCursor']) {
      throw new Error('Threads remain loaded');
    }
    if (loaded.size || keys.size || privateLoads.size) throw new Error('Catalogues remain loaded');
  }
  return { load, startPrivate, loadPrivate, forget, cancel, quiet, stop,
    /** Count the loads still tracked by this computer. */
    get size() { return loaded.size + privateLoads.size; } };
}

/** Ask Codex to resume a previously loaded conversation. */
async function resumeLoadedThread(driver: ThreadLoadDriver, threadId: string) {
  const params = { threadId };
  const response = await driver.rpc('thread/resume', params);
  const parsed = record(response);
  if (record(parsed['thread'])['id'] !== threadId) throw new Error('Thread mismatch');
  return parsed;
}

/** Wait for the thread to unload before reusing its identity. */
export async function unload(driver: Pick<ThreadLoadDriver, 'rpc'>, threadId: string) {
  const deadline = Date.now() + RELOAD_LIMIT_MS;
  const unsubscribeParams = { threadId };
  const unsubscribing = driver.rpc('thread/unsubscribe', unsubscribeParams);
  await beforeDeadline(unsubscribing, deadline);
  for (let attempt = 0; attempt < 100; attempt++) {
    const listParams = {};
    const listing = driver.rpc('thread/loaded/list', listParams);
    const result = await beforeDeadline(listing, deadline);
    const data = record(result)['data'];
    if (!Array.isArray(data) || !data.every(isThreadId)) {
      throw new Error('Loaded threads could not be checked');
    }
    if (!data.includes(threadId)) {
      if (record(result)['nextCursor']) throw new Error('Loaded threads list is incomplete');
      return;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await pause(Math.min(100, remaining));
  }
  throw new Error('Thread did not unload');
}

/** Enforce a single deadline across the thread reload. */
function beforeDeadline(operation: Promise<unknown>, deadline: number) {
  /** Set up completion and timeout handling for this operation. */
  function wait(resolve: (value: unknown) => void, reject: (error: Error) => void) {
    /** Refuse a reload that exceeded its deadline. */
    function expired() { reject(new Error('Thread reload timed out')); }
    const timeout = setTimeout(expired, Math.max(0, deadline - Date.now()));
    /** Return the operation result and clear the timer. */
    function accepted(value: unknown) {
      clearTimeout(timeout);
      if (Date.now() > deadline) expired();
      else resolve(value);
    }
    /** Release the timer and propagate the operation failure. */
    function refused(error: unknown) {
      clearTimeout(timeout);
      reject(new Error('Thread reload failed', { cause: error }));
    }
    void operation.then(accepted, refused);
  }
  return new Promise<unknown>(wait);
}

/** Check that Codex returned a usable thread identifier. */
function isThreadId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Check that the private thread does not persist a conversation on disk. */
function isEphemeralThread(thread: Record<string, unknown>) {
  const environments = thread['environments'];
  return thread['ephemeral'] === true && thread['path'] === null
    && Array.isArray(environments) && environments.length === 0;
}
