import type {
  ChatConversation, chatFeedSchema, chatListSchema, chatParticipantCommandSchema, chatStateCommandSchema,
} from '@opencrane/protocol';
import type { z } from 'zod';
import { ConversationReadFailure } from '../../../state/conversations/conversation-list.types';
import type { PendingChatMessage } from '../../../state/conversations/pending-message.types';

/** Report the outcome without exposing a rejected response to the screen. */
export const DirectResult = {
  /** The reply matched this operation's contract. */
  Ok: 'ok',
  /** Remove protected content when the current user no longer has access. */
  AccessChanged: ConversationReadFailure.AccessChanged,
  /** The recipient cannot accept the message. */
  Refused: 'refused',
  /** Ask the member to correct the request before sending again. */
  Invalid: 'invalid',
  /** Review the latest membership or conversation state before trying again. */
  Conflict: 'conflict',
  /** The network or an unreadable response left the result unconfirmed. */
  Unavailable: ConversationReadFailure.Unavailable,
  /** The server has yet to apply a saved permission. */
  Applying: 'access_applying',
  /** The requested conversation or change was not found. */
  NotFound: 'not_found',
} as const;

/** Keep the distinction between a denied conversation and a temporary failure. */
export type DirectFailure = Exclude<typeof DirectResult[keyof typeof DirectResult], typeof DirectResult.Ok>;

/** A failed request can have a status but never supplies data to display. */
export type DirectOutcome<T> = { kind: typeof DirectResult.Ok; value: T }
  | { kind: DirectFailure; status?: number };

/** Use the same visible row sequence that the server returns. */
export type HistoryPage = z.infer<typeof chatFeedSchema>;

/** Tell the reader when a new join has invalidated the previous rows. */
export type DirectHistory = HistoryPage & { visibilityChanged: boolean };

/** Keep an individual colleague separate from the reviewed participants of a group. */
export type CreateConversation =
  | { id: string; conversationId: string; mode: 'direct'; colleagueId: string }
  | {
      id: string; conversationId: string; mode: 'group'; participantIds: string[];
      groupId?: string; groupSnapshotPosition?: number;
    };

/** Put the conversation id in the request path and send only the saved text and message id. */
export type SendMessage = Pick<PendingChatMessage, 'id' | 'text'>;

/** End a conversation with the original command id. */
export type CloseConversation = Pick<PendingChatMessage, 'id'>;

/** Commands that the direct conversation API can submit to Server. */
export type DirectCommand =
  | CreateConversation
  | SendMessage
  | CloseConversation
  | ParticipantCommand
  | ReadCommand
  | ArchiveCommand;

/** Change only the saved archive choice for this join. */
export type ArchiveCommand = Extract<z.output<typeof chatStateCommandSchema>, { action: 'archive' }>;

/** Mark a visible message as read under the current join. */
export type ReadCommand = Extract<z.output<typeof chatStateCommandSchema>, { action: 'read' }>;

/** Change participants only at the reviewed access position. */
export type ParticipantCommand = z.output<typeof chatParticipantCommandSchema>;

/** Decide how much of the saved history remains visible across two authorised reads. */
export const HistoryAction = {
  /** A new generation requires a fresh set of positions. */
  Rebuild: 'rebuild',
  /** Join the next page at the saved boundary. */
  Append: 'append',
  /** A later join no longer grants access to the previous prefix. */
  Replace: 'replace',
  /** A different event at the same position cannot confirm the previous access. */
  Refuse: 'refuse',
} as const;

/** Distinguish the saved list error from the shorter label the page displays. */
export const ConversationLookup = {
  /** The page cursor no longer matches the current list. */
  ListChanged: ConversationReadFailure.ListChanged,
  /** Offer a fresh lookup once the previous search already restarted. */
  Changed: 'changed',
} as const;

/** The requested conversation can be missing from the first page of results. */
export type ConversationPage = z.output<typeof chatListSchema> & {
  /** Include a separate lookup when a saved link points beyond this page. */
  requested: ChatConversation | undefined;
  /** A changed list needs a new lookup, while a failed request can be retried later. */
  lookupFailure: false | typeof ConversationLookup.Changed | typeof DirectResult.Unavailable;
};

/** Separate a command from a request that only reads an existing conversation. */
export interface DirectWrite
{
  /** Keep the command intact for the single submission. */
  body: DirectCommand;
}
