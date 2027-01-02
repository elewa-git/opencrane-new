/** @file Tell the browser who is signed in and which personal assistant they may use. */
import type { ChatContext } from '@opencrane/protocol-chat-context/types';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { memoryAdmission } from './memory-admission.ts';

/** Hide an assigned assistant until the member has permission to use it. */
export async function personalContext(options: ChatOptions, memberId: string) {
  const result = await options.db.query<{ assistant_id: string }>(
    "SELECT assistant_id FROM computers WHERE silo = $1 AND owner_id = $2 AND kind = 'personal'",
    [options.silo, memberId]);
  const member = await options.db.query<{ display_name: string | null; role: ChatContext['role'] }>(
    'SELECT display_name, role FROM members WHERE silo = $1 AND member_id = $2', [options.silo, memberId]);
  let assistantId: string | null = result.rows[0]?.assistant_id ?? null;
  if (assistantId) {
    const authorisation = memberAuthorisation(options.binding);
    const permission = await authorisation.actsFor(memberId, assistantId);
    if (!permission.allowed) {
      assistantId = null;
    }
  }
  return { memberId, displayName: member.rows[0]?.display_name ?? null, assistantId,
    role: member.rows[0]?.role, memoryAdmission, personalConnections: true };
}
