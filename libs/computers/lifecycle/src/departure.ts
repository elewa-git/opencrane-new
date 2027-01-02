/** @file Pause a departing member's personal computers so Ops can finish their removal. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { field, suspendComputer } from './lifecycle.ts';
import { readHistory, appendChanges, cleanupId } from '@opencrane/people/departure';

/** Pause idle personal computers and confirm losses before a departure can finish. */
async function suspendPersonalComputers(store: EventStore, trigger: EventEnvelope,
  position: number, assistants: Set<string>, deadline: number, now: () => number) {
  const results: string[] = [];
  let count = 0;
  /** Ignore activity that leaves the computer state unchanged. */
  function lifecycle(row: StoredEvent) {
    return ['computer.claimed', 'computer.ready', 'computer.suspended', 'computer.resumed',
      'computer.lost', 'computer.retired'].includes(row.event.type);
  }
  // Read exact personal streams so other computers cannot delay this departure.
  for (const assistantId of assistants) {
    const rows = await readHistory(store, `computer-${assistantId}`, trigger.silo, deadline);
    count += rows.length;
    if (count > 10_000) {
      throw new Error('Departure computer history exceeds limits');
    }
    let latest = rows.findLast(lifecycle)?.event;
    if (!latest) {
      continue;
    }
    if (latest.type === 'computer.lost') {
      // Advance the stream before completion so a claim based on the old loss cannot land later.
      const subject = `computer-${assistantId}`;
      const data = { assistantId, computerId: field(latest.data, 'computerId') };
      const change = { type: 'computer.lost', resource: assistantId, data };
      await appendChanges(store, trigger, position, subject, rows, [change], deadline, now);
      results.push(cleanupId(trigger, change.type, subject, assistantId));
      continue;
    }
    if (latest.type === 'computer.ready') {
      if (await store.head(trigger.subject, deadline) !== position) {
        throw new Error('Departure membership changed');
      }
      const state = { assistantId, computerId: field(latest.data, 'computerId'), latest };
      latest = await suspendComputer(store, state);
    }
    if (latest.type === 'computer.suspended') {
      results.push(latest.id);
    } else if (latest.type !== 'computer.retired') {
      throw new Error('Departure computer busy');
    }
  }
  return results;
}

export { suspendPersonalComputers };
