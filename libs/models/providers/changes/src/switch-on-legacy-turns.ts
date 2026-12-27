/**
 * @file
 * Find turns that still use the earlier shared provider key.
 *
 * Switch-on waits for them, because they were started without a provider choice.
 */
import {
  computerTurnStartedDataSchema,
  computerTurnClosedDataSchema,
} from '@opencrane/events-computers-turns';
import type { SummaryKind } from '@opencrane/event-store-reads-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';

import type { Legacy } from './models/switch-on.model.ts';

/** Begin with no known work on the previous route. */
function emptyLegacy(): Legacy {
  return new Map<string, Map<string, boolean>>();
}

/** Track active work without reopening a turn that has already ended. */
function addLegacy(summary: Legacy, row: StoredEvent) {
  const event = row.event;
  let turns = summary.get(event.subject);
  if (!turns) {
    turns = new Map<string, boolean>();
    summary.set(event.subject, turns);
  }
  if (['computer.lost', 'computer.retired', 'computer.claimed'].includes(event.type)) {
    for (const turnId of turns.keys()) {
      turns.set(turnId, false);
    }
  }
  if (event.type === 'computer.turn_closed') {
    turns.set(computerTurnClosedDataSchema.parse(event.data).turnId, false);
  }
  if (event.type === 'computer.turn_started') {
    const data = computerTurnStartedDataSchema.parse(event.data);
    // Keep a close terminal even if an old start arrives after it.
    if (data.task === 'chat_turn' && !data.providerId && !turns.has(data.turnId)) {
      turns.set(data.turnId, true);
    }
  }
}

/** Detect unfinished turns that still rely on the previous route. */
export function hasLegacy(summary: Legacy) {
  for (const turns of summary.values()) {
    for (const active of turns.values()) {
      if (active) {
        return true;
      }
    }
  }
  return false;
}

/** Read each computer's turns once and add only later changes. */
export const legacy: SummaryKind<Legacy> = {
  name: 'provider-switch-legacy', keep: 4, empty: emptyLegacy, add: addLegacy,
};
