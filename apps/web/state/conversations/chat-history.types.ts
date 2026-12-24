import type { Signal, WritableSignal } from '@angular/core';
import type { ChatConversation, ChatRow } from '@opencrane/protocol';

import type { ComputerMessageState } from './chat-session-status.types';
import type { Turn } from './chat-state.types';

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
  readonly conversations: WritableSignal<ChatConversation[]>;
  /** Keep temporary messages until their saved records arrive. */
  readonly rows: WritableSignal<ChatRow[]>;
  /** Use the displayed turns when choosing an announcement. */
  readonly turns: Signal<Turn[]>;
  /** Show when the last reconnect completed. */
  readonly reconnectedAt: WritableSignal<string>;
  /** Identify a visit even when the reader leaves and reopens the same conversation. */
  currentRevision(): number;
  /** Remove all private data when a read fails its access check. */
  clearAfterAccessChange(): void;
}
