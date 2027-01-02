/** @file Confirm that an assistant's computer is ready and is still the one it claimed. */
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { WrongSiloError } from '@opencrane/event-store-reads-summary';
import {
  computerStream,
  isComputerLifecycle, computerReady, computerClaimed,
} from '@opencrane/events-computers/lifecycle';

import type { ComputerState } from './models/computer-history.model.ts';
import type { ViewAccessOptions } from './options.ts';

const computerIdentity = z.object({
  assistantId: z.string(), computerId: z.string(), generation: z.int().positive(),
});

const ready = computerIdentity.extend({ podUid: z.string().optional() });

type ViewComputer = z.infer<typeof ready>;

/** Detect a replacement Pod even when the assistant and computer IDs match. */
export function sameViewComputer(first: ViewComputer, second: ViewComputer) {
  return first.assistantId === second.assistantId && first.computerId === second.computerId
    && first.generation === second.generation && first.podUid === second.podUid;
}

const computers = new WeakMap<EventStore, Map<string, ComputerState>>();

// Keep at most three event records for each recent computer, even during long chats.
const computersToKeep = 64;

/** Keep computer history separate for each event store. */
function computerCache(store: EventStore) {
  let cache = computers.get(store);
  if (!cache) {
    cache = new Map();
    computers.set(store, cache);
  }
  return cache;
}

/** Bound the cache without letting a slow lookup replace a newer result. */
function keepComputerState(cache: Map<string, ComputerState>, key: string, state: ComputerState) {
  const saved = cache.get(key);
  // Allow checks to overlap. A slow reply cannot move the saved position back.
  if ((state.checkpoint?.sequence ?? 0) < (saved?.checkpoint?.sequence ?? 0)) {
    return;
  }
  cache.delete(key);
  cache.set(key, state);
  if (cache.size > computersToKeep) {
    const keys = cache.keys();
    const oldest = keys.next();
    if (!oldest.done) {
      cache.delete(oldest.value);
    }
  }
}

/** Track the latest claim separately from other lifecycle changes. */
function applyComputerEvent(state: ComputerState, row: StoredEvent)
{
  state.checkpoint = row;
  const type = row.event.type;
  if (isComputerLifecycle(type)) state.latest = row;
  if (type === computerClaimed)
    state.claim = row;
}

/** Verify the last saved event before reusing earlier computer history. */
async function readComputerState(store: EventStore, silo: string, subject: string,
  deadline: number) {
  const cache = computerCache(store);
  const key = JSON.stringify([silo, subject]);
  const previous = cache.get(key);
  const state = { ...previous };
  let pending = state.checkpoint;
  const from = pending?.sequence ?? 1;
  for await (const row of store.readStream(subject, from, deadline)) {
    if (row.event.silo !== silo) throw new WrongSiloError();
    if (pending) {
      // Confirm the last saved event before using the cached readiness and claim.
      if (row.sequence !== pending.sequence || row.event.id !== pending.event.id) break;
      pending = undefined;
    } else {
      applyComputerEvent(state, row);
    }
  }
  if (pending) {
    if (cache.get(key) === previous) {
      cache.delete(key);
    }
    throw new Error('Computer history changed');
  }
  keepComputerState(cache, key, state);
  return state;
}

/** Check readiness and ownership before returning a desktop connection target. */
export async function currentComputer({ store, silo }: ViewAccessOptions, assistantId: string,
  deadline: number)
{
  const subject = `${computerStream}-${assistantId}`;
  const lifecycle = await readComputerState(store, silo, subject, deadline);
  const latest = lifecycle.latest?.event;
  if (latest?.type !== computerReady) {
    throw new Error('Computer unavailable');
  }
  const computer = ready.parse(latest.data);
  const claimed = computerIdentity.parse(lifecycle.claim?.event.data);
  if (computer.assistantId !== assistantId || computer.computerId !== claimed.computerId ||
      computer.generation !== claimed.generation) {
    throw new Error('Computer changed');
  }
  return computer;
}
