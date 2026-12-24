/** @file Keep checked direct chat replies separate from requests and failed reads. */

import type {
  ChatConversation, chatListSchema, chatParticipantCommandSchema, chatStateCommandSchema,
} from '@opencrane/protocol';
import type { z } from 'zod';
import { ConversationReadFailure } from '../../conversation-list.types';
import type { HistoryPage } from '../../chat-history.types';
import type { PendingChatMessage } from '../../pending-message.types';

/** Begin a colleague search before the server has returned a cursor. */
export const firstColleaguePage = '';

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

/** Choose the audience when creating or reopening a human conversation. */
export const DirectMode = {
  /** Address a single colleague. */
  Colleague: 'direct',
  /** Address the reviewed set of participants. */
  Group: 'group',
} as const;

/** Limit the sender to a human conversation. */
export type DirectMode = typeof DirectMode[keyof typeof DirectMode];

/** Confirm the saved event matches the change being checked. */
export const DirectEvent = {
  /** The requested conversation now exists. */
  Created: 'conversation.created',
  /** The message was recorded, independently of delivery. */
  Posted: 'message.posted',
  /** The member's archive choice was saved. */
  Archived: 'conversation.archive_set',
} as const;

/** Keep a command until the member knows whether it was saved. */
export const ChangeState = {
  /** Wait for the saved change to appear in the current view. */
  Applying: 'applying',
  /** Reuse the original id to resolve an interrupted request. */
  Unconfirmed: 'unknown',
  /** Offer the original command again after checking it is missing. */
  Missing: DirectResult.NotFound,
} as const;

/** Keep the possible outcomes of an outstanding command together. */
export type ChangeState = typeof ChangeState[keyof typeof ChangeState];

/** Keep the distinction between a denied conversation and a temporary failure. */
export type DirectFailure = Exclude<typeof DirectResult[keyof typeof DirectResult], typeof DirectResult.Ok>;

/** A failed request can have a status but never supplies data to display. */
export type DirectOutcome<T> =
  | {
      /** Confirm the reply passed its parser. */
      kind: typeof DirectResult.Ok;
      /** Supply the data checked for this operation. */
      value: T;
    }
  | {
      /** Tell the caller which recovery action is possible. */
      kind: DirectFailure;
      /** Keep the HTTP status when the server sent a reply. */
      status?: number;
    };

/** Tell the reader when a new join has invalidated the previous rows. */
export type DirectHistory = HistoryPage & {
  /** Clear previously visible messages when the membership has changed. */
  visibilityChanged: boolean;
};

/** Keep an individual colleague separate from the reviewed participants of a group. */
export type CreateConversation =
  | {
      /** Reuse this command id when checking a lost reply. */
      id: string;
      /** Keep the first message tied to the new chat. */
      conversationId: string;
      /** Start a conversation with one colleague. */
      mode: typeof DirectMode.Colleague;
      /** Identify the other member. */
      colleagueId: string;
    }
  | {
      /** Reuse this command id when checking a lost reply. */
      id: string;
      /** Keep the first message tied to the new chat. */
      conversationId: string;
      /** Create a conversation with the reviewed group. */
      mode: typeof DirectMode.Group;
      /** Send the ids of the people the member reviewed. */
      participantIds: string[];
      /** Name the organisation group when it supplied the recipients. */
      groupId?: string;
      /** Detect a membership change since the audience review. */
      groupSnapshotPosition?: number;
    };

/** Put the conversation id in the request path and send only the saved text and message id. */
export type SendMessage = {
  /** Keep the same message id when posting a retry. */
  id: PendingChatMessage['id'];
  /** Send exactly the text reviewed by the member. */
  text: PendingChatMessage['text'];
};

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

/** Tell Server which part of a member's conversation list to update. */
export const DirectAction = {
  /** Change visibility only for the member who issued this command. */
  Archive: 'archive',
  /** Advance the last read position for the selected membership. */
  Read: 'read',
} as const;

/** Change only the saved archive choice for this join. */
export type ArchiveCommand = Extract<z.output<typeof chatStateCommandSchema>, {
  /** Select only the archive command from the state contract. */
  action: typeof DirectAction.Archive;
}>;

/** Mark a visible message as read under the current join. */
export type ReadCommand = Extract<z.output<typeof chatStateCommandSchema>, {
  /** Select only the read command from the state contract. */
  action: typeof DirectAction.Read;
}>;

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
