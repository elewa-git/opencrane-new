/** @file Check saved group membership before showing choices or starting a group conversation. */

import { z } from 'zod';

import { TeamMembershipEvent, teamCreated } from '@opencrane/events-people-membership';
import type { ChatCommand } from '@opencrane/conversations-commands/types';
import type { chatGroupSnapshotSchema } from '@opencrane/protocol-chat-participants';
import {
  accountResponseSchema, memberGroupLimit,
} from '@opencrane/protocol-people-members';
import type { AccountResponse } from '@opencrane/protocol-people-members/types';
import { memberAuthorisation } from '@opencrane/authz/members';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { maximumInitialParticipants } from '@opencrane/events-conversations-membership/groups';
import {
  readStreamSummary,
  WrongSiloError,
  type SummaryKind,
} from '@opencrane/event-store-reads-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ParticipationOptions } from '@opencrane/people-groups/options';

import { activeChatMember } from '@opencrane/conversations-participation/active-member';
import { ChatRefused, isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { ChatConflict } from '@opencrane/conversations-writes';

/** Refuse a group that cannot be added in a single permission update. */
export class GroupSnapshotTooLarge extends ChatConflict
{
}

/** Ask for another review if the membership or its saved position changes before creation. */
export const groupChangedMessage = 'Group changed; review its members again';

const firstGroup = '';
const tooManyPeople =
  `Select colleagues instead; the group has more than ${maximumInitialParticipants} people`;
const allNames = '';
const searchLimit = 100;
const smallestPage = 1;
const largestPage = 50;
const defaultPageSize = 20;

const nameSearch = z.string();
const trimmedName = nameSearch.trim();
const boundedName = trimmedName.max(searchLimit);
const pageSize = z.coerce.number();
const wholeSize = pageSize.int();
const positiveSize = wholeSize.min(smallestPage);
const boundedSize = positiveSize.max(largestPage);

const queryFields = z.object({
  q: boundedName.default(allNames),
  after: chatIdSchema.optional(),
  limit: boundedSize.default(defaultPageSize),
});

/** Validate search, continuation and page size before looking up the member’s groups. */
export const groupListQuery = queryFields.strict();

type GroupListQuery = z.infer<typeof groupListQuery>;
type GroupCreation = Extract<ChatCommand, { participantIds: string[] }>;
type GroupReview = Pick<GroupCreation, 'groupId' | 'groupSnapshotPosition' | 'participantIds'>;
type GroupChoice = Pick<Awaited<ReturnType<typeof groupFacts>>, 'groupId' | 'name'>;
type GroupMember = z.infer<typeof chatGroupSnapshotSchema>['members'][number];
type AccountGroup = NonNullable<AccountResponse['groups']>[number];
type GroupJoin = { eventId: string; source: AccountGroup['membershipSource'] };
const membershipSource = accountResponseSchema.shape.groups.unwrap().element.shape.membershipSource;
const groupData = z.object({ teamId: chatIdSchema, name: z.string().optional(),
  memberId: chatIdSchema.optional(), membershipSource: membershipSource.optional() });

type GroupFacts = {
  groupId: string | undefined; name: string | undefined; joins: Map<string, GroupJoin>;
};
/** Start at the first saved group event when there is no cached group. */
function emptyGroup(): GroupFacts {
  return { groupId: undefined, name: undefined, joins: new Map<string, GroupJoin>() };
}
/** Keep the latest join and its source until a removal replaces it. */
function addGroup(facts: GroupFacts, row: StoredEvent) {
  getEventDefinition(row.event.type)!.dataSchema.parse(row.event.data);
  const data = groupData.parse(row.event.data);
  if (row.event.subject !== `team-${data.teamId}`) throw new Error('Group history mismatch');
  if (facts.groupId && facts.groupId !== data.teamId) throw new Error('Group history mismatch');
  facts.groupId = data.teamId;
  if (row.event.type === teamCreated) {
    facts.name = data.name;
  }
  if (row.event.type === TeamMembershipEvent.Added && data.memberId) {
    const join = { eventId: row.event.id, source: data.membershipSource ?? 'local' } as const;
    facts.joins.set(data.memberId, join);
  }
  if (row.event.type === TeamMembershipEvent.Removed && data.memberId) {
    facts.joins.delete(data.memberId);
  }
}
/** Charge the cache for every current group member. */
function groupSize(facts: GroupFacts) {
  return facts.joins.size;
}
const groupKind: SummaryKind<GroupFacts> = {
  name: 'chat-group', keep: 64, empty: emptyGroup, add: addGroup,
  budget: { limit: 8192, size: groupSize },
};

/** Check the saved join before allowing desktop control. */
export function hasSavedGroupMember(options: Pick<ParticipationOptions, 'store' | 'silo'>,
  groupId: string, memberId: string, deadline = Infinity) {
  /** Return only the requested membership from the cached group. */
  function includesMember(facts: GroupFacts) {
    return facts.joins.has(memberId);
  }
  return readStreamSummary(options.store, options.silo, `team-${groupId}`, groupKind, deadline,
    includesMember);
}
/** Read the group's current saved state without opening another member's records. */
async function groupFacts(options: ParticipationOptions, groupId: string,
  deadline = performance.now() + 10_000) {
  /** Copy the facts so a later request cannot change this result. */
  function take(facts: GroupFacts, position: number) {
    if (facts.groupId && facts.groupId !== groupId) throw new Error('Group history mismatch');
    return { groupId, name: facts.name, joins: new Map(facts.joins), position };
  }
  try {
    return await readStreamSummary(options.store, options.silo, `team-${groupId}`,
      groupKind, deadline, take);
  } catch (error) {
    if (error instanceof WrongSiloError) throw new ChatRefused('Group refused');
    throw error;
  }
}

/** Require a saved membership and its applied permissions before creating a chat. */
async function ownGroup(options: ParticipationOptions, memberId: string,
  facts: Awaited<ReturnType<typeof groupFacts>>) {
  const join = facts.joins.get(memberId);
  if (!facts.name || !join) throw new ChatRefused('Group refused');
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.team(memberId, facts.groupId);
  if (permission.status === 'unavailable') throw new Error('IAM unavailable');
  if (!permission.allowed || !await auth.applied(join.eventId)) throw new ChatRefused('Group refused');
}

/** Read the own group candidates and their projection position from the same snapshot. */
async function projectedMemberGroups(options: ParticipationOptions, memberId: string, deadline: number) {
  const result = await options.db.query<{ sequence: string | number; group_id: string | null }>(
    `SELECT checkpoint.sequence, candidate.group_id
      FROM projection_checkpoints checkpoint
      LEFT JOIN LATERAL (
        SELECT group_id FROM group_members
        WHERE silo = $1 AND member_id = $2 ORDER BY group_id LIMIT $3
      ) candidate ON true
      WHERE checkpoint.name = 'groups'
      ORDER BY candidate.group_id`,
    [options.silo, memberId, memberGroupLimit + 1], { deadline });
  if (result.rows.length > memberGroupLimit) throw new Error('Member groups exceed read limit');
  const position = Number(result.rows[0]?.sequence);
  if (!Number.isSafeInteger(position) || position < 0) {
    throw new Error('Group projection position unavailable');
  }
  const ids = new Set<string>();
  for (const row of result.rows) {
    if (row.group_id !== null) ids.add(row.group_id);
  }
  return { position, ids };
}

/** List group names and membership sources visible to the signed-in member. */
export async function savedMemberGroups(options: ParticipationOptions, memberId: string) {
  const deadline = performance.now() + 10_000;
  const projected = await projectedMemberGroups(options, memberId, deadline);
  const groups: AccountGroup[] = [];
  for (const groupId of projected.ids) {
    const facts = await groupFacts(options, groupId, deadline);
    const join = facts.joins.get(memberId);
    if (!join) continue;
    if (!facts.name) throw new Error('Group name unavailable');
    groups.push({ name: facts.name, membershipSource: join.source });
  }
  // Include changes saved while reading candidate groups without opening other groups' streams.
  const latestGroupEvent = await options.store.head('team-*', deadline);
  if (latestGroupEvent > projected.position) return null;
  return groups;
}

/** List the member's group choices for creating a chat. */
export async function chatGroups(
  options: ParticipationOptions, memberId: string, input: GroupListQuery,
)
{
  const candidates = await options.db.query<{ group_id: string }>(
    `SELECT g.group_id FROM groups g JOIN group_members m
      ON m.silo = g.silo AND m.group_id = g.group_id
      WHERE g.silo = $1 AND m.member_id = $2 AND g.group_id > $3
      AND ($4 = '' OR strpos(lower(g.name), lower($4)) > 0)
      ORDER BY g.group_id LIMIT $5`,
    [options.silo, memberId, input.after ?? firstGroup, input.q, input.limit + 1]);
  const page = candidates.rows.slice(0, input.limit);
  const rows: GroupChoice[] = [];
  for (const candidate of page) {
    try {
      const facts = await groupFacts(options, candidate.group_id);
      await ownGroup(options, memberId, facts);
      const choice = { groupId: facts.groupId, name: facts.name };
      rows.push(choice);
    } catch (error) {
      if (!(error instanceof Error) || !isChatRefused(error))
        throw error;
    }
  }
  let next: string | null = null;
  if (candidates.rows.length > input.limit)
    next = page.at(-1)?.group_id ?? null;
  return { rows, next };
}

/** List active members with the saved position the requester reviews. */
export async function chatGroupSnapshot(
  options: ParticipationOptions, memberId: string, groupId: string,
)
{
  const facts = await groupFacts(options, groupId);
  await ownGroup(options, memberId, facts);
  const candidates = await options.db.query<GroupMember>(
    `SELECT member_id AS "memberId", display_name AS "displayName" FROM members
      WHERE silo = $1 AND member_id = ANY($2::text[]) ORDER BY member_id`,
    [options.silo, [...facts.joins.keys()]]);
  const names = new Map<string, string | null>();
  for (const candidate of candidates.rows)
    names.set(candidate.memberId, candidate.displayName);
  const members: GroupMember[] = [];
  const ids = [...facts.joins.keys()].sort();
  for (const memberId of ids) {
    try {
      await activeChatMember(options, memberId);
      const member = { memberId, displayName: names.get(memberId) ?? null };
      members.push(member);
    } catch (error) {
      if (!(error instanceof Error) || !isChatRefused(error))
        throw error;
    }
    if (members.length > maximumInitialParticipants) {
      throw new GroupSnapshotTooLarge(tooManyPeople);
    }
  }
  return { groupId, name: facts.name, position: facts.position, members };
}

/** Reject a changed group or participant list before creating the chat. */
export async function reviewedGroup(options: ParticipationOptions, memberId: string,
  input: GroupReview)
{
  if (!input.groupId)
    return;
  const snapshot = await chatGroupSnapshot(options, memberId, input.groupId);
  /** Use the saved member ID even if the display name changed. */
  function memberIdFor(member: GroupMember)
  {
    return member.memberId;
  }
  const ids = snapshot.members.map(memberIdFor);
  const reviewedIds = [...input.participantIds].sort();
  if (snapshot.position !== input.groupSnapshotPosition ||
      JSON.stringify(ids) !== JSON.stringify(reviewedIds)) {
    throw new ChatConflict(groupChangedMessage);
  }
  return snapshot;
}
