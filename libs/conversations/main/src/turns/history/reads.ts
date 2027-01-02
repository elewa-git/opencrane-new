/**
 * @file Find colleagues to chat with and report whether a sent command has taken effect.
 *
 * The browser asks about a command after a lost reply, before the read tables may have caught up.
 */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { z } from 'zod';
import { memberAuthorisation } from '@opencrane/authz/members';
import { activeChatMember } from '@opencrane/conversations-participation/active-member';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { readChatCommandFacts } from '@opencrane/conversations-history-summary';
import { savedCloseMatches } from '@opencrane/conversations-closure';
import { matchesHumanChatCommand } from '@opencrane/conversations-writes';

const colleagueQuery = z.object({
  after: recordIdSchema.default(''),
  q: z.string().trim().max(100).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/** Find colleagues for chat and exclude anyone who is no longer an active member. */
export async function colleagues(options: ChatOptions, memberId: string, query: unknown)
{
  const input = colleagueQuery.parse(query);
  const result = await options.db.query<{ member_id: string; display_name: string | null }>(
    `SELECT member_id, display_name FROM members
      WHERE silo = $1 AND status = 'joined' AND member_id <> $2 AND member_id > $3
      AND ($4 = '' OR strpos(lower(coalesce(display_name, '')), lower($4)) > 0)
      ORDER BY member_id LIMIT $5`,
    [options.silo, memberId, input.after, input.q, input.limit + 1]);
  const page = result.rows.slice(0, input.limit);
  /** Skip a refused colleague but report an unavailable access check. */
  async function candidate(row: (typeof page)[number])
  {
    try {
      await activeChatMember(options, row.member_id);
      return { memberId: row.member_id, displayName: row.display_name };
    } catch (error) {
      if (error instanceof Error && isChatRefused(error))
        return undefined;
      throw error;
    }
  }
  const checks = page.map(candidate);
  const candidates = await Promise.all(checks);
  const rows = [];
  for (const row of candidates) {
    if (row) rows.push(row);
  }
  let next: string | null = null;
  if (result.rows.length > input.limit) next = page.at(-1)?.member_id ?? null;
  return { rows, next };
}

/** Check a saved command within the history visible since this member joined. */
export async function chatChange(
  options: ChatOptions, memberId: string, conversationId: string, commandId: string,
  historyPosition: number,
) {
  const result = await options.db.query<{ event_id: string; type: string; position: string }>(
    `SELECT event_id, type, position FROM conversation_feed
      WHERE silo = $1 AND conversation_id = $2 AND event_id = $3 AND position >= $4`,
    [options.silo, conversationId, commandId, historyPosition]);
  const row = result.rows[0];
  if (!row) {
    return unprojectedChatChange(options, memberId, conversationId, commandId, historyPosition);
  }
  let iam = 'current';
  if (['conversation.created', 'participant.added', 'participant.removed'].includes(row.type)) {
    const applied = await memberAuthorisation(options.binding).applied(row.event_id);
    if (!applied) iam = 'applying';
  }
  return {
    status: 'appended' as const, conversationId, commandId, type: row.type,
    sequence: Number(row.position), projection: { content: 'current', iam },
  };
}

/** Recover only the caller’s own message or close while the read table catches up. */
async function unprojectedChatChange(options: ChatOptions, memberId: string,
  conversationId: string, commandId: string, historyPosition: number) {
  // Let the person who sent the command check it before the feed shows it.
  const missing = { status: 'not_found' as const };
  const { silo, store } = options;
  const facts = await readChatCommandFacts(store, silo, conversationId, commandId);
  if (facts.position === undefined || facts.position < historyPosition) {
    return missing;
  }
  const row = await readEventAt(store, `conversation-${conversationId}`,
    facts.position, performance.now() + 10_000);
  if (!row) {
    return missing;
  }
  const event = row.event;
  const context = { silo, memberId };
  const ownMessage = event.type === 'message.posted' && event.commandId === commandId &&
    matchesHumanChatCommand(event, commandId, conversationId, context);
  if (!ownMessage && !savedCloseMatches(row, commandId, options, memberId, conversationId)) {
    return missing;
  }
  return { status: 'appended' as const, conversationId, commandId,
    type: event.type, sequence: row.sequence,
    projection: { content: 'applying' as const, iam: 'current' as const } };
}
