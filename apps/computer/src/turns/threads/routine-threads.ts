/** @file Prepare one-use private threads for unattended routine turns. */

import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { chatTask, modelForTask } from '@opencrane/models/routing';
import { RoutineFrame } from '../../bridge/frames.ts';
import { CodexPolicy, CodexRequest, CodexSandbox } from '../../codex/notifications/requests.ts';
import type { CodexThreadStart } from '../../codex/notifications/requests.types.ts';
import { jsonObject } from '../../json/message.ts';
import type { JsonObject } from '../../json/message.types.ts';
import { requiredString } from '../input/turn-frame.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { PrivateSession } from './routine-threads.types.ts';

const preparationUnavailable = 'Routine thread unavailable';
const reservationLimit = 4096;
/** Keep prepared and running private turns within the capacity of one Computer. */
export const concurrentTurnLimit = 2;
const preparationWindowMs = 60_000;

/** Start a read-only thread and reject a session that persists work. */
export async function startPrivateThread(session: PrivateSession, taskKind: string)
{
  const params: CodexThreadStart = { model: modelForTask(taskKind),
    approvalPolicy: CodexPolicy.Never,
    sandbox: CodexSandbox.ReadOnly, ephemeral: true, environments: [] };
  const response = jsonObject(await session.rpc(CodexRequest.ThreadStart, params));
  const thread = jsonObject(response['thread']);
  const environments = thread['environments'];
  requiredString(thread, 'id');
  if (thread['ephemeral'] !== true || thread['path'] !== null
    || (environments !== undefined && (!Array.isArray(environments) || environments.length))) {
    throw new Error('Private thread is not ephemeral');
  }
  return response;
}

/** Require one turn, conversation, assistant and requester before reserving a process. */
function preparationIdentity(value: JsonObject)
{
  return {
    id: requiredString(value, 'id'),
    conversationId: requiredString(value, 'conversationId'),
    assistantId: requiredString(value, 'assistantId'),
    requesterId: requiredString(value, 'requesterId'),
  };
}

type Identity = ReturnType<typeof preparationIdentity>;
type Prepared = { identity: Identity; expiresAt: number; timer: NodeJS.Timeout;
  session?: PrivateSession; response?: JsonObject };

/** Own prepared threads until a matching turn claims them or they expire. */
export function routineThreads(open: (() => Promise<PrivateSession>) | undefined,
  track: (work: Promise<void>) => Promise<void>)
{
  const pending = new Map<string, Prepared>();
  const used = new Set<string>();
  /** Track session closure so a later stop can wait for it. */
  function close(session: PrivateSession)
  {
    session.close();
    // Include expiry and late startup cleanup in a later computer Stop receipt.
    void track(session.closed);
  }
  /** Withdraw an unused preparation for the selected turn. */
  function cancel(turnId: string, conversationId?: string)
  {
    const prepared = pending.get(turnId);
    if (conversationId && prepared?.identity.conversationId !== conversationId) {
      return;
    }
    pending.delete(turnId);
    if (!prepared) {
      return;
    }
    // Release only unused preparation; take removes pending before delivery checks.
    used.delete(turnId);
    clearTimeout(prepared.timer);
    if (prepared.session) {
      close(prepared.session);
    }
  }
  /** Discard outstanding preparations before shutdown. */
  function stop()
  {
    for (const turnId of pending.keys()) cancel(turnId);
  }
  /** Start a dedicated child for a checked routine request. */
  async function prepare<Request>(request: Request, activeCount: number)
  {
    const value = jsonObject(request);
    const identity = preparationIdentity(value);
    const expiresAt = value['expiresAt'];
    if (!open || used.has(identity.id) || used.size >= reservationLimit
      || pending.size + activeCount >= concurrentTurnLimit
      || typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt)
      || expiresAt <= Date.now() || expiresAt > Date.now() + preparationWindowMs) {
      throw new Error(preparationUnavailable);
    }
    used.add(identity.id);
    /** Release an unused preparation when its permission expires. */
    function expire()
    {
      // Keep delayed cleanup from a cancelled attempt away from its replacement.
      if (pending.get(identity.id) === prepared) {
        cancel(identity.id, identity.conversationId);
      }
    }
    const timer = setTimeout(expire, expiresAt - Date.now());
    const prepared: Prepared = { identity, expiresAt, timer };
    pending.set(identity.id, prepared);
    try {
      const session = await open();
      if (pending.get(identity.id) !== prepared) {
        close(session);
        throw new Error(preparationUnavailable);
      }
      prepared.session = session;
      void session.closed.then(expire, expire);
      const response = await startPrivateThread(session, chatTask);
      if (pending.get(identity.id) !== prepared || expiresAt <= Date.now()) {
        throw new Error(preparationUnavailable);
      }
      prepared.response = response;
      return { type: RoutineFrame.Prepared, ...identity,
        threadId: requiredString(jsonObject(response['thread']), 'id') };
    } catch (cause) {
      expire();
      throw new Error(preparationUnavailable, { cause });
    }
  }
  /** Transfer a prepared session to the matching turn exactly once. */
  function take(input: Turn)
  {
    const prepared = pending.get(input.id);
    // Consume before checking so a mismatched delivery cannot try another identity.
    pending.delete(input.id);
    if (!prepared)
      throw new Error(preparationUnavailable);
    clearTimeout(prepared.timer);
    const { identity, session, response } = prepared;
    if (!session || !response || prepared.expiresAt <= Date.now()
      || input.executionMode !== TurnExecutionMode.Restricted || input.taskKind !== chatTask
      || input.conversationId !== identity.conversationId
      || input.assistantId !== identity.assistantId || input.requesterId !== identity.requesterId
      || input.threadId !== jsonObject(response['thread'])['id']) {
      if (session)
        close(session);
      throw new Error(preparationUnavailable);
    }
    return { session, response };
  }
  return {
    prepare, take, cancel, stop,
    /** Count preparations that have not yet been claimed. */
    get size()
    {
      return pending.size;
    }
  };
}
