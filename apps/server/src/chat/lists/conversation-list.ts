/** @file Combine visible conversations and the member’s completed welcome in one page. */

import type { z } from 'zod';
import { memberAuthorisation } from '@opencrane/authz/members';
import {
  chatAccess,
  conversationParticipationReader,
  isChatRefused,
} from '@opencrane/conversations/access';
import { chatDisplayData } from '@opencrane/conversations/display';
import { canAdminCloseGroup } from '@opencrane/conversations/group-close-access';
import {
  conversationListCursor,
  newestListMatch,
  ConversationListChanged,
  ConversationListIncomplete,
} from '@opencrane/conversations/list-cursor';
import { summary } from '@opencrane/conversations/list-summary';
import { welcomeListChoice } from '@opencrane/conversations/list-welcome';
import {
  ParticipationApplying as ChatAccessApplying,
} from '@opencrane/conversations/participation';
import { privateSessionReader } from '@opencrane/conversations/private-session';
import { listPreference } from '@opencrane/conversations/state';
import {
  conversationListCandidates,
  conversationListRevision,
} from '@opencrane/projections/conversation-list';
import { conversationListQuery, matchesSection } from '@opencrane/protocol-conversations-list/query';
import type { ChatOptions } from '../options.ts';

type ListStatus = Awaited<ReturnType<typeof summary>>['status'];
type WelcomeChoice = NonNullable<Awaited<ReturnType<typeof welcomeListChoice>>>;
type ConversationMatch = Awaited<ReturnType<typeof visibleListMatches>>['matches'][number];
type ListMatch = ConversationMatch | Pick<WelcomeChoice, 'row' | 'position'>;
type ListQuery = z.infer<typeof conversationListQuery>;
type ListCandidate = Awaited<ReturnType<typeof conversationListCandidates>>[number];
type ListAccess = Awaited<ReturnType<ReturnType<typeof conversationParticipationReader>>>;

/** Decide whether the member can see the close action for this conversation. */
async function listCanClose(options: ChatOptions, memberId: string,
  candidate: ListCandidate, access: ListAccess, status: ListStatus): Promise<boolean> {
  const row = candidate.conversation;
  if (status === 'closed') return false;
  if (row.mode === 'direct') return access.participantIds.includes(memberId);
  if (row.createdBy !== memberId) {
    if (row.mode !== 'group') {
      return false;
    }
    return canAdminCloseGroup(options, memberId, row.createdBy);
  }
  const sharedChild = 'contextKind' in access.created;
  if (row.mode === 'agent_session' && !sharedChild) return true;
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.conversation(memberId, row.conversationId,
    'manage_participants');
  return permission.status !== 'unavailable' && permission.allowed;
}

/** Check access in batches and keep the original activity order for the list revision. */
async function visibleListMatches(options: ChatOptions, memberId: string,
  query: ListQuery, candidates: ListCandidate[]) {
  const visibleCandidates: ListCandidate[] = [];
  const readPrivate = privateSessionReader(options, memberId);
  const readParticipation = conversationParticipationReader(options, memberId);
  /** Skip inaccessible chats and limit each summary to the history the member may read. */
  async function authorisedSummary(candidate: ListCandidate) {
    const row = candidate.conversation;
    try {
      const access = await readParticipation(row.conversationId);
      if (access.joinEventId !== candidate.joinEventId) throw new ConversationListChanged();
      chatDisplayData('conversation.created', access.created);
      if (row.mode === 'agent_session' && !('contextKind' in access.created)) {
        await readPrivate(row.conversationId, access.creation.event);
      }
      if (access.accessPosition !== candidate.participationPosition) {
        throw new ConversationListChanged();
      }
      visibleCandidates.push(candidate);
      const preference = listPreference(access.joinEventId, candidate.state);
      if (!matchesSection(query.section, preference.archived))
        return undefined;
      const display = await summary(options, row.conversationId, row.mode, access.historyPosition);
      const canClose = await listCanClose(options, memberId, candidate, access, display.status);
      const details = { ...display, ...preference, canClose,
        kind: 'conversation' as const };
      const normalisedSearch = query.q.normalize('NFC');
      const search = normalisedSearch.toLowerCase();
      const normalisedTitle = display.title.normalize('NFC');
      const searchableTitle = normalisedTitle.toLowerCase();
      if (!searchableTitle.includes(search)) return undefined;
      // Use the current join time when this person cannot read earlier history.
      let createdAt = row.createdAt;
      if (access.historyPosition > access.creation.sequence) {
        createdAt = candidate.joinedAt;
      }
      if (row.mode !== 'agent_session') {
        // Return current people and join time without details from an earlier creation.
        if (access.historyPosition > access.creation.sequence) {
          return { conversationId: row.conversationId, mode: row.mode,
            createdAt, participantIds: access.participantIds, ...details };
        }
        return { ...row, participantIds: access.participantIds, ...details };
      }
      const { conversationId, mode, assistantId, payingGroupId, createdBy, assistantKind } = row;
      return { conversationId, mode, assistantId, payingGroupId, createdBy, assistantKind,
        createdAt, ...details };
    } catch (error) {
      if (isChatRefused(error) || error instanceof ChatAccessApplying) return undefined;
      throw error;
    }
  }
  type VisibleRow = NonNullable<Awaited<ReturnType<typeof authorisedSummary>>>;
  type VisibleMatch = { row: VisibleRow; position: ListCandidate['scanPosition'] };
  const matches: VisibleMatch[] = [];
  for (let offset = 0; offset < candidates.length; offset += 8) {
    const batch = candidates.slice(offset, offset + 8);
    const checks = batch.map(authorisedSummary);
    const summaries = await Promise.all(checks);
    for (let index = 0; index < summaries.length; index++) {
      const row = summaries[index];
      const candidate = batch[index];
      if (row && candidate) matches.push({ row, position: candidate.scanPosition });
    }
  }
  // Restore activity order after concurrent access checks finish in a different order.
  const visibleIds = new Set<string>();
  for (const candidate of visibleCandidates) visibleIds.add(candidate.conversation.conversationId);
  /** Keep only chats that passed the access checks when comparing list revisions. */
  function isVisible(candidate: ListCandidate) {
    return visibleIds.has(candidate.conversation.conversationId);
  }
  const authorised = candidates.filter(isVisible);
  return { matches, authorised, isVisible };
}

/** Return one page only if the visible chats and welcome entry stayed current. */
export async function conversationList(options: ChatOptions, memberId: string,
  input: unknown, secret: string) {
  const query = conversationListQuery.parse(input);
  const welcome = await welcomeListChoice(options, memberId);
  const candidates = await conversationListCandidates(options.db, options.silo, memberId);
  // Refuse a partial scan without returning rows or positions from denied chats.
  if (candidates.length === 100) throw new ConversationListIncomplete();
  const visible = await visibleListMatches(options, memberId, query, candidates);
  const { matches, authorised, isVisible } = visible;
  const revision = await conversationListRevision(options.db, authorised);
  const welcomeRevision = welcome?.revision ?? null;
  const identity = [options.silo, memberId, query.section, query.q, query.limit,
    revision, welcomeRevision];
  const cursor = conversationListCursor(secret, identity, query.cursor);
  const currentCandidates = await conversationListCandidates(options.db, options.silo, memberId);
  if (currentCandidates.length === 100) throw new ConversationListIncomplete();
  const currentVisible = currentCandidates.filter(isVisible);
  const currentRevision = await conversationListRevision(options.db, currentVisible);
  if (currentRevision !== revision) throw new ConversationListChanged();
  const currentWelcome = await welcomeListChoice(options, memberId);
  if ((currentWelcome?.revision ?? null) !== welcomeRevision) {
    throw new ConversationListChanged();
  }
  await chatAccess(options, { memberId });
  const allMatches: ListMatch[] = [...matches];
  if (welcome && matchesSection(query.section, welcome.archived)) {
    const title = welcome.row.title.toLowerCase();
    const search = query.q.normalize('NFC').toLowerCase();
    if (title.includes(search)) allMatches.push({ row: welcome.row,
      position: welcome.position });
  }
  allMatches.sort(newestListMatch);
  /** Continue after the last displayed chat, using join order to break activity ties. */
  function beforeCursor(match: ListMatch) {
    const [activity, joined] = match.position;
    const [beforeActivity, beforeJoined] = cursor.before;
    return activity < beforeActivity || (activity === beforeActivity && joined < beforeJoined);
  }
  const remaining = allMatches.filter(beforeCursor);
  const page = remaining.slice(0, query.limit);
  /** Return the chat summary without exposing the positions used for pagination. */
  function summaryRow(match: ListMatch) {
    return match.row;
  }
  const rows = page.map(summaryRow);
  let nextCursor: string | null = null;
  if (remaining.length > page.length) {
    const lastVisible = page.at(-1);
    if (!lastVisible) throw new Error('Conversation page unavailable');
    nextCursor = cursor.next(lastVisible.position);
  }
  return { rows, nextCursor };
}
