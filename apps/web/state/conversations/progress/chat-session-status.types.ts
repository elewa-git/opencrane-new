/** @file Describe the computer and reply states that can make a member wait. */

import type { Signal, WritableSignal } from '@angular/core';
import type { ComputerState } from '@opencrane/protocol-chat-feed/types';

/** Capture the current composer, computer and connection before choosing what to show. */
export interface SessionWaitState
{
  /** A message still needs a confirmed reply. */
  queued: boolean;
  /** The selected conversation has work in progress. */
  active: boolean;
  /** Startup can delay an active turn. */
  computer: ComputerState;
  /** Reconnection matters only for an open conversation. */
  selected: boolean;
  /** The chat can receive live updates. */
  connected: boolean;
  /** The first history read has not completed. */
  loading: boolean;
  /** Keep an existing history failure visible. */
  historyFailure: boolean;
}

/**
 * Keep the session's signals live until the next status check. Only the presence of an
 * active turn matters here. Its contents remain with the transcript.
 */
export interface SessionWaitSignals<ActiveTurn>
{
  /** Track the message awaiting confirmation. */
  readonly queued: Signal<boolean>;
  /** Track the selected turn without reading its text. */
  readonly active: Signal<ActiveTurn | undefined>;
  /** Track whether the selected assistant's computer can run work. */
  readonly computer: Signal<ComputerState>;
  /** Read the selected conversation id. */
  readonly selected: Signal<string>;
  /** Listen for live connection changes. */
  readonly connected: Signal<boolean>;
  /** Wait for the first successful history read. */
  readonly loading: Signal<boolean>;
  /** Keep history errors distinct from a lost connection. */
  readonly historyFailure: Signal<boolean>;
}

/** Give the workspace one reason for waiting when several conditions apply. */
export const SessionWaitReason = {
  /** Preserve an empty label when the workspace can proceed. */
  None: '',
  /** The sender can check or retry the queued message. */
  Queued: 'queued',
  /** The active turn is waiting for its computer. */
  Starting: 'starting',
  /** The selected chat has lost its live connection. */
  Reconnecting: 'reconnecting',
} as const;

/** Limit the workspace status to the labels it can display. */
export type SessionWaitReason = typeof SessionWaitReason[keyof typeof SessionWaitReason];

/** Apply computer messages to the chat session that owns the connection. */
export interface ComputerMessageState
{
  /** Keep the last reported computer state. */
  computer: WritableSignal<ComputerState>;
  /** Announce when sending pauses or resumes. */
  announcement: WritableSignal<string>;
  /** Show maintenance separately from ordinary startup. */
  dispatcherReady: WritableSignal<boolean>;
  /** Warn the member after recovery. */
  computerRecovered: WritableSignal<boolean>;
  /** Identify work affected by the last loss. */
  computerLostAt: WritableSignal<string>;
}
