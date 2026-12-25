/** @file Describe how an assistant session checks an outstanding Stop request. */

import type { WritableSignal } from '@angular/core';
import type { SavedChatCommand, StopChatCommand } from '../requests/chat-session-http.types';
import type { Turn } from '../turns/chat-state.types';

/** Keep the current turn and request together through a lost response. */
export type StopScreen = {
  /** Stop only the reply the member can currently see. */
  active(): Turn | undefined;
  /** Block another request during a Stop attempt. */
  busy: WritableSignal<boolean>;
  /** Report a safe explanation when the command cannot be confirmed. */
  error: WritableSignal<string>;
  /** Restrict the request to the current conversation. */
  selected(): string;
  /** Ignore a result if the member has changed sessions. */
  revision(): number;
  /** Send one command with the original turn id. */
  request(path: string, body: StopChatCommand): Promise<void>;
  /** Read saved events after the command is recorded. */
  catchUp(conversationId: string, revision: number): Promise<void>;
  /** Check a lost reply without repeating the command. */
  recorded(command: SavedChatCommand): Promise<boolean>;
  /** Pass an unexpected failure back to the session. */
  fail(error: Error): void;
};
