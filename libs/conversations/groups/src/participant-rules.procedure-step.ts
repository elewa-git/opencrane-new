/** @file Decide who may change the people in a conversation and which changes are allowed. */
import { z } from 'zod';

import { memberAuthorisation } from '@opencrane/authz/members';
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { ChatConflict } from '@opencrane/conversations-writes';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { maximumInitialParticipants } from '@opencrane/events-conversations-membership/groups';
import { participantAction } from '@opencrane/protocol-chat-participants';
import { PermissionStatus } from '@opencrane/authz/models/permission-status';

import type { Input, Access } from './models/participant-command.model.ts';

/** Allow invitations only in group and shared side conversations. */
export function requireParticipantConversation(access: Access)
{
  if (access.created.mode === ConversationMode.Group || 'contextKind' in access.created)
    return;
  throw new ChatRefused('Group or shared child conversation required');
}

/** Require a member to have agreed to share the earlier messages. */
const reviewAcknowledged = z.literal(true);
/** Refuse a review answer where there is nothing to review. */
const noReview = z.never();

/** Require agreement to share earlier messages when inviting someone to a side chat. */
export function requireHistoryReview(input: Input, access: Access)
{
  if ('contextKind' in access.created) {
    if (input.action === participantAction.Add) {
      let acknowledged: boolean | undefined;
      if ('historyReleaseAcknowledged' in input)
        acknowledged = input.historyReleaseAcknowledged;
      reviewAcknowledged.parse(acknowledged);
    }
  } else if ('historyReleaseAcknowledged' in input) {
    noReview.parse(input.historyReleaseAcknowledged);
  }
}

/** Let a member leave and reserve changes to other people for the creator. */
export async function requireParticipantAction(options: ChatOptions, memberId: string,
  conversationId: string, input: Input, access: Access)
{
  requireParticipantConversation(access);
  const targetId = input.action === participantAction.Leave ? memberId : input.participantId;
  const selfRemoval = input.action !== participantAction.Add && targetId === memberId;
  if (targetId === access.created.createdBy && input.action !== participantAction.Add) {
    throw new ChatRefused('The creator must remain in the conversation');
  }
  if (selfRemoval)
    return;
  if (access.created.createdBy !== memberId)
    throw new ChatRefused('Creator required');
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.conversation(memberId, conversationId, 'manage_participants');
  if (permission.status === PermissionStatus.Unavailable)
    throw new Error('IAM unavailable');
  if (!permission.allowed)
    throw new ChatRefused('Participant management refused');
}

/** Refuse a stale list or a change that would exceed the participant limit. */
export function validateEdit(access: Access, input: Input, memberId: string)
{
  if (access.accessPosition !== input.expectedAccessPosition) {
    throw new ChatConflict('Participants changed; reload before editing');
  }
  const targetId = input.action === participantAction.Leave ? memberId : input.participantId;
  const present = access.participantIds.includes(targetId);
  if (input.action === participantAction.Add) {
    if (present || access.participantIds.length >= maximumInitialParticipants) {
      throw new ChatConflict('Participant cannot be added');
    }
  } else if (!present) {
    throw new ChatConflict('Participant is already absent');
  }
}
