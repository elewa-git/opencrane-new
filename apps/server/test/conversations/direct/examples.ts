/** @file Name the choices and events expected from direct conversations and groups. */

import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import { messageObjectSchema } from '@opencrane/protocol-json';
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Check the saved sequence and keep all reply fields for exact comparison. */
export const savedCommand = appendReceiptSchema.and(messageObjectSchema);

/** Compare the exact event order after a refused or repeated command. */
export function eventType(row: StoredEvent)
{
  return row.event.type;
}

/** Use the third member for checks outside the ordinary direct conversation. */
export const memberCarol = 'carol';

/** Start with the first page and no extra filters. */
export const emptyQuery = '';

/** Subscribe only to the conversation requested by this member. */
export const conversationTopic = 'conversation';

/** Withdraw membership while the older OpenFGA grants are still present. */
export const memberRemoved = 'member.removed';

/** Set the member’s choice to archive or restore the conversation. */
export const archiveEvent = 'conversation.archive_set';

/** Save the most recent message the member has read. */
export const advanceEvent = 'conversation.read_advanced';

/** Keep the conversation readable after posting ends. */
export const closedChat = 'closed';

/** Allow ordinary posts to the new conversation. */
export const openChat = 'open';

/** Invite another participant into the current group. */
export const addParticipant = 'add';

/** Ask the group creator to remove a member. */
export const removeParticipant = 'remove';

/** End the signed-in member’s own participation. */
export const leaveGroup = 'leave';

/** Keep archive changes private to one participant. */
export const archiveChoice = 'archive';

/** Save one participant’s progress through visible messages. */
export const readChoice = 'read';

/** Expect ordinary human conversations to have no Computer. */
export const withoutComputer = 'not_applicable';

/** Hide the details of a change that cannot be found. */
export const missingChange = 'not_found';

/** Read the history through the normal HTTP route. */
export const httpTransport = 'http';

/** Read saved messages through the WebSocket subscription. */
export const socketTransport = 'websocket';

/** Identify the message sent while history is being loaded. */
export const concurrentMessage = 'concurrent';

/** Remove access while Server prepares the second conversation summary. */
export const secondSubject = 'two';

/** Refuse to disclose the conversation before access checks catch up. */
export const waitingForAccess = 'access_applying';

/** Test access to a group that belongs to the sales team. */
export const salesTeam = 'team-sales';

/** Refuse to continue when the permitted scan cannot establish a full page. */
export const incompletePage = 'list_incomplete';

/** Invalidate the saved cursor when its query or visible results change. */
export const changedPage = 'list_changed';

/** Allow time to start the temporary test services. */
export const serviceTimeoutMs = 120_000;

/** Bound the delay between removing membership and closing a socket. */
export const removalWindowMs = 2_000;
