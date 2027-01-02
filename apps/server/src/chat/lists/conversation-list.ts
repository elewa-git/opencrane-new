/** @file Combine visible conversations and the member’s completed welcome in one page. */

import type { z } from 'zod';

import { memberAuthorisation } from '@opencrane/authz/members';
import {
  chatAccess,
  conversationParticipationReader,
} from '@opencrane/conversations-participation/access';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { chatDisplayData } from '@opencrane/conversations-history-public/display';
import { canAdminCloseGroup } from '@opencrane/conversations-closure/group-access';
import {
  newestListMatch,
  ConversationListIncomplete,
} from '@opencrane/projections-conversations-list/order';
import { listCursor, ListChanged } from '@opencrane/projections-pagination';
import { summary } from '@opencrane/conversations-history-public/list-summary';
import { welcomeListChoice } from '@opencrane/conversations/list-welcome';
import {
  ParticipationApplying as ChatAccessApplying,
} from '@opencrane/conversations-participation/refusals';
import { privateSessionReader } from '@opencrane/conversations-sessions-access/private';
import { listPreference } from '@opencrane/conversations-preferences/list-preference';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { MemberAccessStatus } from '@opencrane/people/member-refusal';
import {
  conversationListCandidates,
  conversationListRevision,
  conversationListScanLimit,
} from '@opencrane/projections-conversations-list';
import { conversationStatusSchema } from '@opencrane/protocol-conversations/modes';
import { conversationRow } from '@opencrane/protocol-conversations/rows';
import {
  type conversationListQuery,
  matchesSection,
} from '@opencrane/protocol-conversations-list/query';

import type { ChatOptions } from '../options.ts';

type ListStatus = Awaited<ReturnType<typeof summary>>['status'];
type WelcomeChoice = NonNullable<Awaited<ReturnType<typeof welcomeListChoice>>>;
type ConversationMatch = Awaited<ReturnType<typeof visibleListMatches>>['matches'][number];
type ListMatch = {
  row: ConversationMatch['row'] | WelcomeChoice['row'];
  position: ConversationMatch['position'];
};
type ListQuery = z.infer<typeof conversationListQuery>;
type ListCandidate = Awaited<ReturnType<typeof conversationListCandidates>>[number];
type ListAccess = Awaited<ReturnType<ReturnType<typeof conversationParticipationReader>>>;

const manageParticipants = 'manage_participants';
const summaryBatchSize = 8;
const missingPage = 'Conversation page unavailable';

/** Make case and equivalent Unicode spellings match when searching titles. */
function searchableText(text: string)
{
  const normalised = text.normalize('NFC');
  return normalised.toLowerCase();
}

/** Decide whether the member can see the close action for this conversation. */
async function listCanClose(
  options: ChatOptions, memberId: string, candidate: ListCandidate,
  access: ListAccess, status: ListStatus,
): Promise<boolean>
{
  const row = candidate.conversation;
  if (status === conversationStatusSchema.enum.Closed)
    return false;
  if (row.mode === ConversationMode.Colleague)
    return access.participantIds.includes(memberId);
  if (row.createdBy !== memberId) {
    if (row.mode !== ConversationMode.Group) {
      return false;
    }
    return canAdminCloseGroup(options, memberId, row.createdBy);
  }
  const sharedChild = 'contextKind' in access.created;
  if (row.mode === ConversationMode.Assistant && !sharedChild)
    return true;
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.conversation(memberId, row.conversationId, manageParticipants);
  return permission.status !== MemberAccessStatus.Unavailable && permission.allowed;
}

/** Check access in batches and keep the original activity order for the list revision. */
async function visibleListMatches(
  options: ChatOptions, memberId: string, query: ListQuery, candidates: ListCandidate[],
)
{
  const visibleCandidates: ListCandidate[] = [];
  const readPrivate = privateSessionReader(options, memberId);
  const readParticipation = conversationParticipationReader(options, memberId);
  /** Skip inaccessible chats and limit each summary to the history the member may read. */
  async function authorisedSummary(candidate: ListCandidate)
  {
    const row = candidate.conversation;
    try {
      const access = await readParticipation(row.conversationId);
      if (access.joinEventId !== candidate.joinEventId)
        throw new ListChanged();
      chatDisplayData(ConversationEventType.Created, access.created);
      if (row.mode === ConversationMode.Assistant && !('contextKind' in access.created)) {
        await readPrivate(row.conversationId, access.creation.event);
      }
      if (access.accessPosition !== candidate.participationPosition) {
        throw new ListChanged();
      }
      visibleCandidates.push(candidate);
      const preference = listPreference(access.joinEventId, candidate.state);
      if (!matchesSection(query.section, preference.archived))
        return undefined;
      const display = await summary(options, row.conversationId, row.mode, access.historyPosition);
      const canClose = await listCanClose(options, memberId, candidate, access, display.status);
      const details = {
        ...display, ...preference, canClose, kind: conversationRow,
      } as const;
      const search = searchableText(query.q);
      const searchableTitle = searchableText(display.title);
      if (!searchableTitle.includes(search))
        return undefined;
      // Use the current join time when this person cannot read earlier history.
      let createdAt = row.createdAt;
      if (access.historyPosition > access.creation.sequence) {
        createdAt = candidate.joinedAt;
      }
      if (row.mode !== ConversationMode.Assistant) {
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
      if (error instanceof Error && (isChatRefused(error) || error instanceof ChatAccessApplying))
        return undefined;
      throw error;
    }
  }
  type VisibleRow = NonNullable<Awaited<ReturnType<typeof authorisedSummary>>>;
  type VisibleMatch = { row: VisibleRow; position: ListCandidate['scanPosition'] };
  const matches: VisibleMatch[] = [];
  for (let offset = 0; offset < candidates.length; offset += summaryBatchSize) {
    const batch = candidates.slice(offset, offset + summaryBatchSize);
    const checks = batch.map(authorisedSummary);
    const summaries = await Promise.all(checks);
    for (let index = 0; index < summaries.length; index++) {
      const row = summaries[index];
      const candidate = batch[index];
      if (row && candidate) {
        const match = { row, position: candidate.scanPosition };
        matches.push(match);
      }
    }
  }
  // Restore activity order after concurrent access checks finish in a different order.
  const visibleIds = new Set<string>();
  for (const candidate of visibleCandidates)
    visibleIds.add(candidate.conversation.conversationId);
  /** Keep only chats that passed the access checks when comparing list revisions. */
  function isVisible(candidate: ListCandidate)
  {
    return visibleIds.has(candidate.conversation.conversationId);
  }
  const authorised = candidates.filter(isVisible);
  return { matches, authorised, isVisible };
}

/** Return one page only if the visible chats and welcome entry stayed current. */
export async function conversationList(
  options: ChatOptions, memberId: string, query: ListQuery, secret: string,
)
{
  const welcome = await welcomeListChoice(options, memberId);
  const candidates = await conversationListCandidates(options.db, options.silo, memberId);
  // Refuse a partial scan without returning rows or positions from denied chats.
  if (candidates.length === conversationListScanLimit)
    throw new ConversationListIncomplete();
  const visible = await visibleListMatches(options, memberId, query, candidates);
  const { matches, authorised, isVisible } = visible;
  const revision = await conversationListRevision(options.db, authorised);
  const welcomeRevision = welcome?.revision ?? null;
  const identity = [options.silo, memberId, query.section, query.q, query.limit,
    revision, welcomeRevision];
  const cursor = listCursor(secret, identity, query.cursor);
  const currentCandidates = await conversationListCandidates(options.db, options.silo, memberId);
  if (currentCandidates.length === conversationListScanLimit)
    throw new ConversationListIncomplete();
  const currentVisible = currentCandidates.filter(isVisible);
  const currentRevision = await conversationListRevision(options.db, currentVisible);
  if (currentRevision !== revision)
    throw new ListChanged();
  const currentWelcome = await welcomeListChoice(options, memberId);
  if ((currentWelcome?.revision ?? null) !== welcomeRevision) {
    throw new ListChanged();
  }
  const member = { memberId };
  await chatAccess(options, member);
  const allMatches: ListMatch[] = [...matches];
  if (welcome && matchesSection(query.section, welcome.archived)) {
    const title = welcome.row.title.toLowerCase();
    const search = searchableText(query.q);
    if (title.includes(search)) {
      const welcomeEntry = { row: welcome.row, position: welcome.position };
      allMatches.push(welcomeEntry);
    }
  }
  allMatches.sort(newestListMatch);
  /** Continue after the last displayed chat, using join order to break activity ties. */
  function beforeCursor(match: ListMatch)
  {
    const [activity, joined] = match.position;
    const [beforeActivity, beforeJoined] = cursor.before;
    return activity < beforeActivity || (activity === beforeActivity && joined < beforeJoined);
  }
  const remaining = allMatches.filter(beforeCursor);
  const page = remaining.slice(0, query.limit);
  /** Return the chat summary without exposing the positions used for pagination. */
  function summaryRow(match: ListMatch)
  {
    return match.row;
  }
  const rows = page.map(summaryRow);
  let nextCursor: string | null = null;
  if (remaining.length > page.length) {
    const lastVisible = page.at(-1);
    if (!lastVisible)
      throw new Error(missingPage);
    nextCursor = cursor.next(lastVisible.position);
  }
  return { rows, nextCursor };
}
