/** @file Limit draft delivery to the session details needed for this message and its files. */

import type { Signal } from '@angular/core';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';

import type { UploadBatchStore } from '../../files/uploads/upload-batch.store';
import type { TranscriptStore } from '../history/transcript.store';
import type { SessionDraftsStore } from './session-drafts.store';

/** Check the active visit before applying a late receipt or opening a new conversation. */
export interface DeliverySession
{
  /** Keep each attempt in the conversation the sender chose. */
  readonly selected: Signal<string>;
  /** Check that the conversation is still open before attaching files. */
  readonly selectedConversation: Signal<ChatConversation | undefined>;
  /** Wait for a newly created conversation to appear in the member’s list. */
  readonly conversations: Signal<ChatConversation[]>;
  /** Read saved changes that may have closed the conversation. */
  readonly rows: Signal<ChatRow[]>;
  /** Attribute a locally confirmed message to the signed-in member. */
  readonly memberId: Signal<string>;
  /** Check that an assistant is assigned before uploading. */
  readonly assistantId: Signal<string | null>;
  /** Address a new conversation to the chosen assistant. */
  readonly selectedAssistantId: Signal<string | null>;
  /** Wait for required personal setup when it applies to this conversation. */
  readonly setupIssue: Signal<ChatContext['personalChatIssue']>;
  /** Avoid starting an upload while a message or Stop is in progress. */
  readonly busy: Signal<boolean>;
  /** Refuse new work after access ends. */
  readonly denied: Signal<boolean>;
  /** Reconnect the live feed after the first file starts a conversation. */
  readonly connected: Signal<boolean>;
  /** Keep retries and receipts with the files that the member selected. */
  readonly uploadBatch: UploadBatchStore;
  /** Reuse the same draft and payer for a retry. */
  readonly drafts: {
    /** Capture the sender’s text and selected payer under one command id. */
    prepare: SessionDraftsStore['prepare'];
    /** Remove the matching submitted text after the server accepts the command. */
    confirmed: SessionDraftsStore['confirmed'];
    /** Reuse the draft’s conversation id for the first file and message. */
    uploadId: SessionDraftsStore['uploadId'];
  };
  /** Show a confirmed message while the live feed catches up. */
  readonly transcript: Pick<TranscriptStore, 'submitted'>;
  /** Ignore late work after navigation, revocation or destruction. */
  currentRevision(): number;
}
