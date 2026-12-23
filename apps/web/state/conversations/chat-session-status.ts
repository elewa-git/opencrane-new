import type { WritableSignal } from '@angular/core';
import type { ComputerState, ServerMessage } from '@opencrane/protocol';

/** Show the most relevant reason the selected chat cannot continue yet. */
export function sessionWaitingReason(
  queued: boolean,
  active: boolean,
  computer: ComputerState,
  selected: boolean,
  connected: boolean,
  loading: boolean,
  historyFailure: boolean,
): string {
  if (queued) return 'queued';
  if (active && computer !== 'ready') return 'starting';
  if (selected && !connected && !loading && !historyFailure) return 'reconnecting';
  return '';
}

/** Announce recovery once and tell the reader when sending can resume. */
export function updateComputerStatus(
  computer: WritableSignal<ComputerState>,
  announcement: WritableSignal<string>,
  state: ComputerState,
): void {
  const previous = computer();
  computer.set(state);
  if (state === previous) return;
  if (state === 'recovering') {
    announcement.set('Your computer is recovering. Sending is paused.');
  } else if (previous === 'recovering' && state === 'ready') {
    announcement.set('Your computer is ready again. You can send.');
  }
}

export interface ComputerMessageState {
  computer: WritableSignal<ComputerState>;
  announcement: WritableSignal<string>;
  dispatcherReady: WritableSignal<boolean>;
  computerRecovered: WritableSignal<boolean>;
  computerLostAt: WritableSignal<string>;
}

/** Update the parts of the computer status included in each checked message. */
export function applyComputerMessage(state: ComputerMessageState, message: ServerMessage): void {
  if (!('computerState' in message)) {
    return;
  }
  if (message.dispatcherReady !== undefined) {
    state.dispatcherReady.set(message.dispatcherReady);
  }
  if (message.computerState) {
    updateComputerStatus(state.computer, state.announcement, message.computerState);
  }
  if (message.computerRecovered !== undefined) {
    state.computerRecovered.set(message.computerRecovered);
  }
  if (message.computerLostAt !== undefined) {
    state.computerLostAt.set(message.computerLostAt);
  }
}
