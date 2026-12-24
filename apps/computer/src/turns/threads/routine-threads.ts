/** @file Prepare one-use private threads for unattended routine turns. */

import type { RecallOwner } from '../../private/recall/receipts.types.ts';
import { modelForTask } from '@opencrane/models/routing';
import { record } from '../../codex/http.ts';
import { requiredString, type Turn } from '../input/turn-frame.ts';

/** Connection to an isolated child and the signals used to retire it. */
export interface PrivateSession {
  /** Identity required when this session permits Recall. */
  recallOwner?: RecallOwner | undefined;
  /** Send a request to the private child. */
  rpc(this: void, method: string, params: Record<string, unknown>): Promise<unknown>;
  /** Ask the session to release its connection. */
  close(this: void): void;
  /** Signal that the private connection has closed. */
  closed: Promise<void>;
  /** Optional proof that the child process has exited. */
  exited?: Promise<void>;
}

/** Start a read-only thread and reject a session that persists work. */
export async function startPrivateThread(session: PrivateSession, taskKind: string) {
  const params = { model: modelForTask(taskKind), approvalPolicy: 'never',
    sandbox: 'read-only', ephemeral: true, environments: [] };
  const response = record(await session.rpc('thread/start', params));
  const thread = record(response['thread']);
  const environments = thread['environments'];
  requiredString(thread, 'id');
  if (thread['ephemeral'] !== true || thread['path'] !== null
    || (environments !== undefined && (!Array.isArray(environments) || environments.length))) {
    throw new Error('Private thread is not ephemeral');
  }
  return response;
}

type Identity = Pick<Turn, 'id' | 'conversationId' | 'assistantId' | 'requesterId'>;
type Prepared = { identity: Identity; expiresAt: number; timer: NodeJS.Timeout;
  session?: PrivateSession; response?: Record<string, unknown> };

/** Own prepared threads until a matching turn claims them or they expire. */
export function routineThreads(open: (() => Promise<PrivateSession>) | undefined,
  track: (work: Promise<void>) => Promise<void>) {
  const pending = new Map<string, Prepared>();
  const used = new Set<string>();
  /** Track session closure so a later stop can wait for it. */
  function close(session: PrivateSession) {
    session.close();
    // Include expiry and late startup cleanup in a later computer Stop receipt.
    void track(session.closed);
  }
  /** Withdraw an unused preparation for the selected turn. */
  function cancel(turnId: string, conversationId?: string) {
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
  function stop() {
    for (const turnId of pending.keys()) cancel(turnId);
  }
  /** Start a dedicated child for a checked routine request. */
  async function prepare(value: Record<string, unknown>, activeCount: number) {
    const identity = { id: requiredString(value, 'id'),
      conversationId: requiredString(value, 'conversationId'),
      assistantId: requiredString(value, 'assistantId'),
      requesterId: requiredString(value, 'requesterId') };
    const expiresAt = value['expiresAt'];
    if (!open || used.has(identity.id) || used.size >= 4096 || pending.size + activeCount >= 2
      || typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt)
      || expiresAt <= Date.now() || expiresAt > Date.now() + 60_000) {
      throw new Error('Routine thread unavailable');
    }
    used.add(identity.id);
    /** Release an unused preparation when its permission expires. */
    function expire() {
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
        throw new Error('Routine thread unavailable');
      }
      prepared.session = session;
      void session.closed.then(expire, expire);
      const response = await startPrivateThread(session, 'chat_turn');
      if (pending.get(identity.id) !== prepared || expiresAt <= Date.now()) {
        throw new Error('Routine thread unavailable');
      }
      prepared.response = response;
      return { type: 'routine_prepared', ...identity,
        threadId: requiredString(record(response['thread']), 'id') };
    } catch {
      expire();
      throw new Error('Routine thread unavailable');
    }
  }
  /** Transfer a prepared session to the matching turn exactly once. */
  function take(input: Turn) {
    const prepared = pending.get(input.id);
    // Consume before checking so a mismatched delivery cannot try another identity.
    pending.delete(input.id);
    if (!prepared) throw new Error('Routine thread unavailable');
    clearTimeout(prepared.timer);
    const { identity, session, response } = prepared;
    if (!session || !response || prepared.expiresAt <= Date.now()
      || input.executionMode !== 'restricted' || input.taskKind !== 'chat_turn'
      || input.conversationId !== identity.conversationId
      || input.assistantId !== identity.assistantId || input.requesterId !== identity.requesterId
      || input.threadId !== record(response['thread'])['id']) {
      if (session) close(session);
      throw new Error('Routine thread unavailable');
    }
    return { session, response };
  }
  return {
    prepare, take, cancel, stop,
    /** Count preparations that have not yet been claimed. */
    get size() { return pending.size; }
  };
}
