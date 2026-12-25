/** @file Load the right tools and instructions whenever a turn enters a Codex thread. */

import { randomBytes } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { SessionProcess } from '@opencrane/events/session-configuration/types';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { modelForTask } from '@opencrane/models/routing';
import { computerSessionConfiguration, type computerSessionInstructions } from '../../codex/codex-config.ts';
import { CodexPolicy, CodexRequest, CodexSandbox } from '../../codex/notifications/requests.ts';
import type { CodexThreadStart } from '../../codex/notifications/requests.types.ts';
import { jsonObject } from '../../json/message.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import { privateCatalogue, samePrivateTools } from '../../private/recall/catalogue.ts';
import { parseTools } from '../input/turn-frame.ts';
import type { ToolServer, Turn } from '../input/turn-frame.types.ts';
import type { PrivateThreadBinding, RecallOwner, ThreadLoadDriver } from './thread-loads.types.ts';
import {
  instructionToolConfig, threadInstructions, threadToolsConfig,
} from './loading/configuration.ts';

type PrivateThreadSession = RecallOwner & Pick<PrivateThreadBinding, 'session'>;

interface PrivateLoad
{
  binding?: PrivateThreadBinding;
  owner: PrivateThreadSession;
  response?: JsonObject;
  approvedIdentity?: ReturnType<typeof privateIdentity>;
  registration: PrivateThreadBinding['registration'];
  session: PrivateThreadBinding['session'];
  loadKey: string;
  turnId: string;
  identity: ReturnType<typeof privateOwnerIdentity>;
  tools: ToolServer[];
  thread?: string;
  ended: boolean;
}

/** Read the identity of the private session owner. */
function privateOwnerIdentity(binding: PrivateThreadSession)
{
  const { turnId, conversation, generation, inputGeneration, caller } = binding;
  return { turnId, conversation, generation, inputGeneration, caller };
}

/** Check which caller and grant own the loaded thread. */
function privateIdentity(binding: PrivateThreadBinding)
{
  const owner = privateOwnerIdentity(binding);
  const grant = structuredClone(binding.grant);
  const fields = Object.keys(grant);
  return { owner, grant, fields };
}

/** Require the approved tools for this private turn. */
function privateTools(input: Turn, binding: Pick<PrivateThreadBinding, 'tools'>)
{
  const tools = parseTools(input.tools);
  const expected = parseTools(binding.tools);
  const refusal = 'Private tool list refused';
  if (!samePrivateTools(tools, expected))
    throw new Error(refusal);
  privateCatalogue(tools, refusal);
  return tools;
}

/** Validate the private grant before accepting it for this session. */
function checkedPrivateGrant(input: Turn, binding: PrivateThreadBinding)
{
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
function ignorePrivateCleanupFailure()
{ /* Keep upstream errors out of private load failures. */
}

const reloadLimitMs = 10_000;
const unloadAttempts = 100;
const unloadPollMs = 100;
const loadKeyBytes = 16;

/** Generate a fresh catalogue reference for each registration. */
function newLoadKey(): string
{
  const bytes = randomBytes(loadKeyBytes);
  return bytes.toString('hex');
}

/** Indicate that Codex could not safely prepare the requested thread. */
export class ThreadLoadFailed extends Error
{
}

/** Track which instructions and tool lists belong to each loaded thread. */
export function threadLoads(driver: ThreadLoadDriver, cancelled: ReadonlySet<string> = new Set())
{
  let stopped = false;
  const keys = new Set<string>();
  const loaded = new Map<string, { fingerprint?: string; loadKey: string }>();
  const preparing = new Map<string, string>();
  const privateLoads = new Map<string, PrivateLoad>();

  /** Register a catalogue for the new load before discovery starts. */
  async function register(input: Turn, loadKey: string, thread?: string)
  {
    if (stopped || cancelled.has(input.id))
      throw new Error('Thread loading stopped');
    keys.add(loadKey);
    if (driver.catalogue) {
      await driver.catalogue(loadKey, input.conversationId, input.tools ?? [], thread, input.id);
    } else if (input.tools?.length)
      throw new Error('Tool catalogue unavailable');
    if (stopped || cancelled.has(input.id)) {
      await drop(loadKey);
      throw new Error('Thread loading stopped');
    }
  }

  /** Release the registration associated with an earlier load. */
  async function drop(loadKey: string)
  {
    await driver.dropCatalogue?.(loadKey);
    keys.delete(loadKey);
  }

  /** Stop the active load and clear its outstanding work. */
  async function stop()
  {
    stopped = true;
    const privatePending = [...privateLoads.values()].map(removePrivate);
    const pending = [...keys].map(drop);
    await Promise.all([...privatePending, ...pending]);
  }

  /** Forget cached instructions when a thread is released. */
  async function forget(thread: string)
  {
    for (const entry of privateLoads.values()) {
      if (entry.thread === thread)
        await removePrivate(entry);
    }
    const previous = loaded.get(thread);
    loaded.delete(thread);
    if (previous)
      await drop(previous.loadKey);
  }

  /** Prevent a cancelled turn from completing its load. */
  async function cancel(turnId: string)
  {
    const entry = privateLoads.get(turnId);
    if (entry)
      await removePrivate(entry);
    const loadKey = preparing.get(turnId);
    if (loadKey)
      await drop(loadKey);
  }

  /** Wait for the registered servers to finish tool discovery. */
  async function requireDiscovery(input: Turn, loadKey: string)
  {
    if (!input.tools?.length)
      return;
    if (!driver.discovered)
      throw new Error('Tool discovery unavailable');
    await driver.discovered(loadKey);
  }

  /** Prepare the configuration and identity for a thread load. */
  async function prepare(input: Turn, previousThread: string | undefined,
    startParams: CodexThreadStart)
  {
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
    if (previousThread)
      await unloadPrevious(previousThread);
    return startLoad(input, previousThread, startParams, fingerprint, instructions);
  }

  /** Unload the previous chat when its tools or instructions changed. */
  async function unloadPrevious(thread: string)
  {
    const previousLoad = loaded.get(thread);
    // Forget confirmation first: an unload can take effect even when its reply is lost.
    if (previousLoad)
      delete previousLoad.fingerprint;
    loaded.delete(thread);
    try {
      await unload(driver, thread);
    } finally {
      if (previousLoad)
        await drop(previousLoad.loadKey);
    }
  }

  /** Release an abandoned catalogue before returning a load failure. */
  async function abandon(loadKey: string, orphanThread: string | undefined)
  {
    try {
      if (orphanThread)
        await unload(driver, orphanThread);
    } finally {
      await drop(loadKey);
    }
  }

  /** Begin loading the selected thread into Codex. */
  async function startLoad(input: Turn, previousThread: string | undefined,
    startParams: CodexThreadStart, fingerprint: string,
    instructions: ReturnType<typeof computerSessionInstructions>)
  {
    const loadKey = newLoadKey();
    preparing.set(input.id, loadKey);
    let newThread: string | undefined;
    try {
      await register(input, loadKey, previousThread);
      const config = instructionToolConfig(input.tools, loadKey, instructions);
      let response: JsonObject;
      if (previousThread) {
        const params = { threadId: previousThread, config };
        response = jsonObject(await driver.rpc(CodexRequest.ThreadResume, params));
      } else {
        const params = { ...startParams, config };
        response = jsonObject(await driver.rpc(CodexRequest.ThreadStart, params));
      }
      const thread = jsonObject(response['thread'])['id'];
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
      if (!previousThread)
        orphanThread = newThread;
      await abandon(loadKey, orphanThread);
      throw error;
    } finally {
      preparing.delete(input.id);
    }
  }

  /** Reuse a matching thread or replace its configuration before the turn starts. */
  async function load(input: Turn, previousThread: string | undefined,
    startParams: CodexThreadStart)
  {
    try {
      const configuration = computerSessionConfiguration(input);
      if (configuration.process !== SessionProcess.Persistent) {
        throw new Error('Private binding required');
      }
      return await prepare(input, previousThread, startParams);
    } catch (cause) {
      throw new ThreadLoadFailed('Tools could not be reloaded', { cause });
    }
  }
  /** Require the expected owner of an isolated thread. */
  function checkPrivateOwner(entry: PrivateLoad, input: Turn,
    owner: PrivateThreadSession = entry.owner)
  {
    if (stopped || entry.ended || cancelled.has(entry.turnId)
      || privateLoads.get(entry.turnId) !== entry
      || !isDeepStrictEqual(privateOwnerIdentity(owner), entry.identity)
      || owner.registration !== entry.registration || owner.session !== entry.session
      || owner.registration.caller !== owner.caller
      || input.executionMode !== TurnExecutionMode.Restricted || input.id !== owner.turnId
      || input.conversationId !== owner.conversation) {
      throw new Error('Private binding refused');
    }
  }

  /** Recheck the private caller and tools before using the session. */
  function checkPrivate(entry: PrivateLoad, input: Turn)
    : asserts entry is PrivateLoad & { thread: string }
  {
    const binding = entry.binding;
    if (!binding)
      throw new Error('Private binding refused');
    checkPrivateOwner(entry, input, binding);
    if (!isDeepStrictEqual(privateIdentity(binding), entry.approvedIdentity)
      || !samePrivateTools(privateTools(input, binding), entry.tools)) {
      throw new Error('Private binding refused');
    }
    const thread = jsonObject(entry.response?.['thread']);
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
      || !binding.authority.check(identity))
      throw new Error('Private binding refused');
  }

  /** Record a private load against its caller. */
  async function registerPrivate(entry: PrivateLoad, input: Turn)
  {
    checkPrivate(entry, input);
    if (!driver.catalogue || !driver.dropCatalogue) {
      throw new Error('Private catalogue unavailable');
    }
    const tools = structuredClone(entry.tools);
    const generations = { generation: entry.owner.generation,
      inputGeneration: entry.owner.inputGeneration };
    await driver.catalogue(entry.loadKey, input.conversationId, tools,
      entry.thread, entry.turnId, generations);
    checkPrivate(entry, input);
  }

  /** Release a private session that will no longer be used. */
  async function abandonPrivate(entry: PrivateLoad)
  {
    try {
      await drop(entry.loadKey);
    } finally {
      try {
        if (entry.thread)
          await unload(entry.session, entry.thread);
      } finally {
        entry.session.close();
      }
    }
  }

  /** Remove the matching private load from active tracking. */
  async function removePrivate(entry: PrivateLoad)
  {
    if (entry.ended)
      return;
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
  async function failPrivate(entry: PrivateLoad): Promise<never>
  {
    // Drop again if cancellation overtook a native reply or catalogue registration.
    const cleanup = entry.ended ? abandonPrivate(entry) : removePrivate(entry);
    await cleanup.catch(ignorePrivateCleanupFailure);
    throw new ThreadLoadFailed('Private tools could not be loaded');
  }

  /** Verify that a new private load still belongs to its original caller. */
  function checkPrivateStart(entry: PrivateLoad, input: Turn)
  {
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
  async function startPrivate(input: Turn, owner: PrivateThreadSession)
  {
    if (stopped || privateLoads.has(input.id) || owner.registration.caller !== owner.caller) {
      throw new ThreadLoadFailed('Private tools could not be loaded');
    }
    const entry: PrivateLoad = { owner, registration: owner.registration,
      session: owner.session, loadKey: newLoadKey(),
      turnId: input.id, identity: privateOwnerIdentity(owner),
      tools: structuredClone(parseTools(input.tools)), ended: false };
    privateLoads.set(input.id, entry);
    /** Forget the private load when its connection ends. */
    function closed()
    {
      const cleanup = removePrivate(entry);
      void cleanup.catch(ignorePrivateCleanupFailure);
    }
    void entry.session.closed.then(closed, closed);
    try {
      checkPrivateStart(entry, input);
      const proposed = { tools: parseTools(input.tools) };
      const tools = privateTools(input, proposed);
      const config = threadToolsConfig(tools, entry.loadKey);
      const params: CodexThreadStart = { model: modelForTask(input.taskKind),
        approvalPolicy: CodexPolicy.Never,
        sandbox: CodexSandbox.ReadOnly, ephemeral: true, environments: [], config };
      const response = jsonObject(await entry.session.rpc(CodexRequest.ThreadStart, params));
      const thread = jsonObject(response['thread']);
      if (isThreadId(thread['id']))
        entry.thread = thread['id'];
      if (!entry.thread || !isEphemeralThread(thread))
        throw new Error('Private thread refused');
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
  async function loadPrivate(input: Turn, binding: PrivateThreadBinding)
  {
    const entry = privateLoads.get(input.id);
    if (!entry || entry.binding || !entry.response
      || binding.registration !== entry.registration || binding.session !== entry.session) {
      throw new ThreadLoadFailed('Private tools could not be loaded');
    }
    entry.binding = binding;
    try {
      // A missing grant must release the registration and the native thread.
      if (!binding.grant)
        throw new Error('Private binding refused');
      entry.approvedIdentity = privateIdentity(binding);
      await registerPrivate(entry, input);
      // Retry discovery only after the real native id has been recorded and approved.
      // Requests made during thread/start cannot read a catalogue that does not yet exist.
      await entry.session.rpc(CodexRequest.ReloadToolServers, {});
      checkPrivate(entry, input);
      const params = { threadId: entry.thread };
      await entry.session.rpc(CodexRequest.ListToolServers, params);
      checkPrivate(entry, input);
      if (!driver.discovered)
        throw new Error('Private discovery unavailable');
      await beforeDeadline(driver.discovered(entry.loadKey), Date.now() + reloadLimitMs);
      checkPrivate(entry, input);
      if (jsonObject(entry.response['thread'])['id'] !== entry.thread) {
        throw new Error('Private thread refused');
      }
      return entry.response;
    } catch {
      return failPrivate(entry);
    }
  }

  /** Check whether loading work has stopped. */
  async function quiet()
  {
    const params = {};
    const result = jsonObject(await driver.rpc(CodexRequest.ThreadLoadedList, params));
    const threads = result['data'];
    if (!Array.isArray(threads) || !threads.every(isThreadId) || result['nextCursor']) {
      throw new Error('Loaded threads could not be checked');
    }
    for (const thread of threads) {
      await forget(thread);
      await unload(driver, thread);
    }
    const remaining = jsonObject(await driver.rpc(CodexRequest.ThreadLoadedList, params));
    if (!Array.isArray(remaining['data']) || remaining['data'].length || remaining['nextCursor']) {
      throw new Error('Threads remain loaded');
    }
    if (loaded.size || keys.size || privateLoads.size)
      throw new Error('Catalogues remain loaded');
  }
  return { load, startPrivate, loadPrivate, forget, cancel, quiet, stop,
    /** Count the loads still tracked by this computer. */
    get size()
    {
      return loaded.size + privateLoads.size;
    } };
}

/** Ask Codex to resume a previously loaded conversation. */
async function resumeLoadedThread(driver: ThreadLoadDriver, threadId: string)
{
  const params = { threadId };
  const parsed = jsonObject(await driver.rpc(CodexRequest.ThreadResume, params));
  if (jsonObject(parsed['thread'])['id'] !== threadId)
    throw new Error('Thread mismatch');
  return parsed;
}

/** Wait for the thread to unload before reusing its identity. */
export async function unload(driver: Pick<ThreadLoadDriver, 'rpc'>, threadId: string)
{
  const deadline = Date.now() + reloadLimitMs;
  const unsubscribeParams = { threadId };
  await beforeDeadline(driver.rpc(CodexRequest.ThreadUnsubscribe, unsubscribeParams), deadline);
  for (let attempt = 0; attempt < unloadAttempts; attempt++) {
    const listParams = {};
    const result = jsonObject(await beforeDeadline(
      driver.rpc(CodexRequest.ThreadLoadedList, listParams), deadline,
    ));
    const data = result['data'];
    if (!Array.isArray(data) || !data.every(isThreadId)) {
      throw new Error('Loaded threads could not be checked');
    }
    if (!data.includes(threadId)) {
      if (result['nextCursor'])
        throw new Error('Loaded threads list is incomplete');
      return;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0)
      break;
    await pause(Math.min(unloadPollMs, remaining));
  }
  throw new Error('Thread did not unload');
}

/** Enforce a single deadline across the thread reload. */
function beforeDeadline<Result>(operation: Promise<Result>, deadline: number): Promise<Result>
{
  /** Set up completion and timeout handling for this operation. */
  function wait(resolve: (value: Result) => void, reject: (error: Error) => void)
  {
    /** Refuse a reload that exceeded its deadline. */
    function expired()
    {
      reject(new Error('Thread reload timed out'));
    }
    const timeout = setTimeout(expired, Math.max(0, deadline - Date.now()));
    /** Return the operation result and clear the timer. */
    function accepted(value: Result)
    {
      clearTimeout(timeout);
      if (Date.now() > deadline)
        expired();
      else
        resolve(value);
    }
    /** Release the timer and propagate the operation failure. */
    function refused<Reason>(error: Reason)
    {
      clearTimeout(timeout);
      reject(new Error('Thread reload failed', { cause: error }));
    }
    void operation.then(accepted, refused);
  }
  return new Promise<Result>(wait);
}

/** Check that Codex returned a usable thread identifier. */
function isThreadId(value: JsonValue | undefined): value is string
{
  return typeof value === 'string' && value.length > 0;
}

/** Check that the private thread does not persist a conversation on disk. */
function isEphemeralThread(thread: JsonObject)
{
  const environments = thread['environments'];
  return thread['ephemeral'] === true && thread['path'] === null
    && Array.isArray(environments) && environments.length === 0;
}
