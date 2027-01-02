/** @file Load the part of a conversation that a member may read. */
import type { FastifyRequest, FastifyReply } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { readConversation } from '@opencrane/projections-conversations-feed/reading';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember } from '../../members/guard.ts';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { displayHistory, historyQuery, loadHistory } from '@opencrane/conversations-history-public';
import type { ChatOptions } from '../options.ts';

/** Limit the live subscription to the history visible at its latest access check. */
export async function chatRows(options: ChatOptions, conversationId: string,
  mode: 'agent_session' | 'direct' | 'group', since = 0, joinPosition = 0) {
  const visibleSince = Math.max(since, joinPosition - 1);
  const result = await readConversation(options.db, options.silo, conversationId, visibleSince);
  return displayHistory(options, conversationId, mode, result);
}

/** Check current membership after loading the page, including when the read fails. */
export async function chatHistoryReply(request: FastifyRequest, reply: FastifyReply,
  config: AuthConfig, options: ChatOptions | undefined, conversationId: string) {
  const session = sessionFor(request, config, new Date());
  if (!session) throw new MemberRefusal(401, 'refused');
  if (!options || !options.silo || !config.expectedOrgId) {
    throw new MemberRefusal(503, 'unavailable');
  }
  if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
    throw new MemberRefusal(403, 'refused');
  }
  const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
  if (!memberId) throw new MemberRefusal(403, 'refused');
  const paging = historyQuery.parse(request.query);
  let loaded: Awaited<ReturnType<typeof loadHistory>> | undefined;
  let loadingError: Error | undefined;
  try {
    loaded = await loadHistory(options, conversationId, memberId, paging);
  } catch (error) {
    loadingError = new Error('Conversation history unavailable', { cause: error });
  }
  // Check current access once, after loading and before returning any prose.
  const checks = { write: false, conversationId };
  const { access } = await requireMember(request, reply, config, options, checks);
  if (loadingError) throw loadingError;
  if (!loaded || access.joinEventId !== loaded.joinEventId) {
    throw new ChatRefused('Conversation participation changed');
  }
  const result = await displayHistory(options, conversationId, loaded.mode, loaded.result);
  return reply.send(result);
}
