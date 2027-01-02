/** @file Limit each private Computer credential to its original turn and thread until expiry. */
import { sha256Hex as digest } from '@opencrane/events-digest';
import { randomBytes } from 'node:crypto';

interface Binding {
  turnId: string;
  conversation: string;
  generation: number;
  inputGeneration: number;
  expires: number;
}
interface Caller extends Binding {
  digest: string;
  thread?: string;
  timer: NodeJS.Timeout;
}

/** Keep private turn credentials with the computer that issued them. */
export function privateCallers(dropped: (turnId: string, thread?: string) => void) {
  const active = new Map<string, Caller>();
  // Keep ended identities until restart so delayed registration cannot restore access.
  const used = new Set<string>();

  /** End access before notifying the bridge that a turn closed. */
  function remove(turnId: string) {
    const entry = active.get(turnId);
    if (!entry) return;
    active.delete(turnId);
    clearTimeout(entry.timer);
    dropped(turnId, entry.thread);
  }

  /** Check expiry on use even when the timer has yet to run. */
  function live(turnId: string) {
    const entry = active.get(turnId);
    if (entry && Date.now() >= entry.expires) {
      remove(turnId);
      return undefined;
    }
    return entry;
  }

  /** Limit the lifetime and number of private callers on this computer. */
  function register(binding: Binding) {
    if (active.size >= 2 || used.size >= 4096 || used.has(binding.turnId)
      || !binding.turnId || !binding.conversation
      || binding.turnId.length > 200 || binding.conversation.length > 200
      || !Number.isSafeInteger(binding.generation) || binding.generation < 1
      || !Number.isSafeInteger(binding.inputGeneration) || binding.inputGeneration < 1
      || !Number.isSafeInteger(binding.expires) || binding.expires <= Date.now()
      || binding.expires > Date.now() + 120_000) throw new Error('Private caller refused');
    const caller = randomBytes(32).toString('hex');
    const turnId = binding.turnId;
    /** Release the caller when the grant expires. */
    function close() { remove(turnId); }
    const timer = setTimeout(close, binding.expires - Date.now());
    timer.unref();
    const entry: Caller = { ...binding, digest: digest(`Bearer ${caller}`), timer };
    used.add(turnId);
    active.set(turnId, entry);
    /** Keep one thread for each active private turn. */
    function bind(thread: string) {
      if (live(turnId) !== entry || !thread || thread.length > 200
        || (entry.thread !== undefined && entry.thread !== thread)) {
        throw new Error('Private caller refused');
      }
      for (const other of active.values()) {
        if (other !== entry && other.thread === thread) throw new Error('Private caller refused');
      }
      entry.thread = thread;
    }
    return { caller, bind, close };
  }

  /** Compare only the digest of the supplied authorisation header. */
  function identify(authorization: string) {
    const supplied = digest(authorization);
    for (const entry of active.values()) {
      if (entry.digest === supplied && live(entry.turnId)) return entry.turnId;
    }
    return undefined;
  }

  /** Never let a private turn fall back to the ordinary caller after expiry. */
  function permits(callerTurn: string | undefined, turnId: string, thread?: string) {
    if (!callerTurn) return !used.has(turnId);
    const entry = live(turnId);
    return callerTurn === turnId && entry !== undefined
      && (thread === undefined || entry.thread === thread);
  }

  /** Refuse a thread or request that belongs to a different turn or generation. */
  function check(input: Record<string, unknown>) {
    const turnId = String(input['turnId']);
    const entry = live(turnId);
    if (used.has(turnId) && !entry) throw new Error('Private caller refused');
    for (const other of active.values()) {
      if (other.thread && other.thread === input['thread'] && other.turnId !== turnId) {
        throw new Error('Private caller refused');
      }
    }
    if (!entry) return false;
    if (entry.conversation !== input['conversation'] || entry.generation !== input['generation']
      || entry.inputGeneration !== input['inputGeneration']
      || entry.thread !== input['thread']) throw new Error('Private caller refused');
    return true;
  }

  /** Release all active turns before shutting down the registry. */
  function close() {
    for (const turnId of active.keys()) remove(turnId);
  }
  return { register, identify, permits, check, remove, close };
}
