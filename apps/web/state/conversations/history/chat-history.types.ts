/** @file Describe the session checks needed to load chat history. */

import type { Signal } from '@angular/core';

import type { SessionProgressStore } from '../session/session-progress.store';
import type { SessionListStore } from '../session/session-list.store';
import type { TranscriptStore } from './transcript.store';
import type { Turn } from '../turns/chat-state.types';

/** Connect one chat's saved history to the session that checks access and owns the socket. */
export interface ChatHistorySession
{
  /** Ignore incoming updates for other conversations. */
  readonly selected: Signal<string>;
  /** Reject updates after access has been withdrawn. */
  readonly denied: Signal<boolean>;
  /** Confirm a reconnect only after the socket is open and the saved history is current. */
  readonly connected: Signal<boolean>;
  /** Refresh the session list when a message changes the last activity. */
  readonly sessions: Pick<SessionListStore, 'updateSummaries'>;
  /** Keep temporary messages until their saved records arrive. */
  readonly transcript: TranscriptStore;
  /** Use the displayed turns when choosing an announcement. */
  readonly turns: Signal<Turn[]>;
  /** Keep live status and recovery announcements with the current conversation. */
  readonly progress: SessionProgressStore;
  /** Identify a visit even when the reader leaves and reopens the same conversation. */
  currentRevision(): number;
  /** Remove all private data when a read fails its access check. */
  clearAfterAccessChange(): void;
}
