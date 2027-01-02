/** @file Describe which parts of a chat the Files panel needs to check a screenshot. */

import type { Signal } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';

import type { ChatAttachment } from '../records/attachment.types.ts';
import type { Turn } from '../../conversations/turns/chat-state.types';

/** Read the current session and ask it to check history without owning the connection. */
export interface WorkspaceFileSession
{
  /** Identify the conversation that will receive a screenshot. */
  readonly selected: Signal<string>;
  /** Identify the reader when checking file ownership. */
  readonly memberId: Signal<string>;
  /** Stop showing status when the reader loses access. */
  readonly denied: Signal<boolean>;
  /** Check the creator of the selected conversation before offering assistant files. */
  readonly conversations: Signal<ChatConversation[]>;
  /** Use only the attachment records visible in this session. */
  readonly attachments: Signal<ChatAttachment[]>;
  /** Find generated files and screenshots already shown with a message. */
  readonly turns: Signal<Turn[]>;
  /** Match a rejected screenshot to its saved refusal. */
  readonly rows: Signal<ChatRow[]>;
  /** Return true only when the selected conversation is still current after the read. */
  refresh(): Promise<boolean>;
}
