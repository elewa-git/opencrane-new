import type { chatFeedSchema, chatParticipantCommandSchema, chatStateCommandSchema } from '@opencrane/protocol';
import type { z } from 'zod';
import type { PendingChatMessage } from './conversations-data';

/** Distinguish a denied conversation from a pending permission or missing change. */
export type DirectFailure = 'access_changed' | 'refused' | 'invalid' | 'conflict'
  | 'unavailable' | 'access_applying' | 'not_found';

/** A failed request can have a status but never supplies data to display. */
export type DirectOutcome<T> = { kind: 'ok'; value: T }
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
  | z.output<typeof chatParticipantCommandSchema>
  | z.output<typeof chatStateCommandSchema>;
