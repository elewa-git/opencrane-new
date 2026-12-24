/** @file Describe the session and access checks needed to load a page of chat history. */

import type { Signal, WritableSignal } from '@angular/core';
import type { chatFeedSchema } from '@opencrane/protocol';
import type { z } from 'zod';

import type { ComputerMessageState } from '../progress/chat-session-status.types';
import type { SessionListStore } from '../session/session-list.store';
import type { TranscriptStore } from './transcript.store';
import type { Turn } from '../turns/chat-state.types';

/** Use the same visible row sequence that the server returns. */
export type HistoryPage = z.infer<typeof chatFeedSchema>;

/** Connect one chat's saved history to the session that checks access and owns the socket. */
export interface ChatHistorySession extends ComputerMessageState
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
  /** Show when the last reconnect completed. */
  readonly reconnectedAt: WritableSignal<string>;
  /** Identify a visit even when the reader leaves and reopens the same conversation. */
  currentRevision(): number;
  /** Remove all private data when a read fails its access check. */
  clearAfterAccessChange(): void;
}
