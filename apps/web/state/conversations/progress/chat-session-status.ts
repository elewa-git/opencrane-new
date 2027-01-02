/** @file Keep computer status and waiting notices in step with the current assistant turn. */

import { computed, type WritableSignal } from '@angular/core';
import { computerStateSchema } from '@opencrane/protocol-chat-feed';
import type { ComputerState } from '@opencrane/protocol-chat-feed/types';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import {
  SessionWaitReason, type ComputerMessageState, type SessionWaitSignals, type SessionWaitState,
} from './chat-session-status.types';

/** Defer the first read until the chat has finished creating its signals. */
export function sessionWaiting<ActiveTurn>(session: SessionWaitSignals<ActiveTurn>)
{
  /** Track every input even when a queued message takes priority. */
  function currentReason(): SessionWaitReason
  {
    const state: SessionWaitState = {
      queued: session.queued(),
      active: Boolean(session.active()),
      computer: session.computer(),
      selected: Boolean(session.selected()),
      connected: session.connected(),
      loading: session.loading(),
      historyFailure: session.historyFailure(),
    };
    return sessionWaitingReason(state);
  }

  return computed(currentReason);
}

/** Show the most relevant reason the selected chat cannot continue yet. */
export function sessionWaitingReason(state: SessionWaitState): SessionWaitReason
{
  if (state.queued)
    return SessionWaitReason.Queued;
  if (state.active && state.computer !== computerStateSchema.enum.ready)
    return SessionWaitReason.Starting;
  if (state.selected && !state.connected && !state.loading && !state.historyFailure)
    return SessionWaitReason.Reconnecting;

  return SessionWaitReason.None;
}

/** Announce recovery once and tell the reader when sending can resume. */
export function updateComputerStatus(
  computer: WritableSignal<ComputerState>,
  announcement: WritableSignal<string>,
  state: ComputerState,
): void
{
  const previous = computer();
  computer.set(state);
  if (state === previous)
    return;

  if (state === computerStateSchema.enum.recovering)
    announcement.set('Your computer is recovering. Sending is paused.');
  else if (previous === computerStateSchema.enum.recovering && state === computerStateSchema.enum.ready)
    announcement.set('Your computer is ready again. You can send.');
}

/** Update the parts of the computer status included in each checked message. */
export function applyComputerMessage(state: ComputerMessageState, message: ServerMessage): void
{
  if (!('computerState' in message))
    return;

  if (message.dispatcherReady !== undefined)
    state.dispatcherReady.set(message.dispatcherReady);
  if (message.computerState)
    updateComputerStatus(state.computer, state.announcement, message.computerState);
  if (message.computerRecovered !== undefined)
    state.computerRecovered.set(message.computerRecovered);
  if (message.computerLostAt !== undefined)
    state.computerLostAt.set(message.computerLostAt);
}
