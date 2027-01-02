/** @file Describe what the watcher knows about each assistant's computer from saved events. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import type { computerActivity } from '../computer-activity.ts';

/** Pair an assistant with its computer and the last saved change to that computer. */
export interface ComputerState {
  /** Name the assistant that uses the computer. */
  assistantId: string;
  /** Name the computer and the Sandbox that runs it. */
  computerId: string;
  /** Give the last lifecycle event, which decides what the computer should do next. */
  latest: EventEnvelope;
  /** Keep the last readiness event so a replaced Pod can be recognised. */
  ready?: EventEnvelope;
}

/** Keep everything the watcher has learned so a failed read can continue where it stopped. */
export interface ComputerWatchState {
  /** Give the last event that was applied in full. */
  position: number;
  /** Find the current state of each computer by assistant ID. */
  computers: Map<string, ComputerState>;
  /** Decide from chats and membership whether a computer is idle. */
  activity: ReturnType<typeof computerActivity>;
  /** Keep the saved events of each computer by subject. */
  histories: Map<string, StoredEvent[]>;
}
