/** @file Show who is in a conversation and what the viewer may do with that list. */
import { conversationParticipation } from '@opencrane/conversations-participation/access';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

import { requireParticipantConversation } from './participant-rules.procedure-step.ts';

/** Show the people on the current list and the position used to review it. */
export async function participantList(options: ChatOptions, memberId: string,
  conversationId: string) {
  const access = await conversationParticipation(options, memberId, conversationId);
  requireParticipantConversation(access);
  const result = await options.db.query<{ member_id: string; display_name: string | null }>(
    'SELECT member_id, display_name FROM members WHERE silo = $1 AND member_id = ANY($2)',
    [options.silo, access.participantIds]);
  const names = new Map<string, string | null>();
  for (const row of result.rows) names.set(row.member_id, row.display_name);
  /** Keep the member visible even when their display name is missing. */
  function person(participantId: string) {
    return { memberId: participantId, displayName: names.get(participantId) ?? null };
  }
  const rows = access.participantIds.map(person);
  const creator = access.created.createdBy === memberId;
  return { rows, joinPosition: access.joinPosition, accessPosition: access.accessPosition,
    canManage: creator, canLeave: !creator };
}
