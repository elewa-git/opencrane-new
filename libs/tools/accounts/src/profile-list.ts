/** @file Read the selected account and assemble a member’s page of saved profiles. */
import { z } from 'zod';

import { conversationListCursor, ConversationListChanged } from '@opencrane/conversations/list-cursor';
import { history } from '@opencrane/event-store/event-history';
import { personalConnectionCreation } from '@opencrane/events-connections/accounts';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import { ProfileAction } from '@opencrane/events-connections/profiles';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { ConnectionSelectionStatus } from '@opencrane/models/connection-selection';
import { readActiveMember } from '@opencrane/people/member-authority';
import type { Query as ProjectionQuery } from '@opencrane/projections/db';
import { connectionProfileCheckpoint } from '@opencrane/projections-connections-profiles/checkpoint';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';

import { loadPersonalProfileMetadata } from './connection-profile-admin-read.ts';
import type { GroupOptions } from './options.types.ts';

const pageTimeoutMs = 10_000;
const maximumPageSize = 50;
const defaultPageSize = 20;
const maximumCursorLength = 2_000;
const profileStreams = 'connection-*';
const listPurpose = 'connection-profile-list';

/** Choose which saved accounts to show after reading their current status. */
const ProfileFilter = {
  /** Include every profile belonging to the member. */
  All: 'all',
  /** Show accounts with saved credentials, including those awaiting verification. */
  Saved: 'saved',
  /** Show profiles the member can no longer use. */
  Unavailable: ConnectionSelectionStatus.Unavailable,
} as const;

const requestNumber = z.coerce.number();
const pageSize = requestNumber.int();
const positivePageSize = pageSize.min(1);
const boundedPageSize = positivePageSize.max(maximumPageSize);
const profileFilter = z.enum(ProfileFilter);
const cursorText = z.string();
const cursorToken = cursorText.max(maximumCursorLength);

/** Accept one page of saved profiles with an optional availability filter. */
export const profileListQuery = z.strictObject({
  limit: boundedPageSize.default(defaultPageSize),
  status: profileFilter.default(ProfileFilter.All),
  cursor: cursorToken.optional(),
});

// PostgreSQL can return large integer columns as decimal strings.
const indexNumber = z.coerce.number<number | string>();
const indexPosition = indexNumber.int();
const nonNegativePosition = indexPosition.nonnegative();
const progressSchema = z.object({
  sequence: nonNegativePosition,
  generation: nonNegativePosition,
});
const candidateSchema = z.object({
  profile_id: recordIdSchema,
  position: indexPosition.positive(),
});
const candidateRows = z.array(candidateSchema);
const serverSchema = z.object({ server_id: recordIdSchema });

type Query = z.output<typeof profileListQuery>;
type ProfilePage = { query: Query; candidates: z.output<typeof candidateRows> };
type Metadata = NonNullable<Awaited<ReturnType<typeof loadPersonalProfileMetadata>>>;
type ProfileRow = Metadata & { ownerKind: typeof ConnectionOwner.Personal; selected: boolean };

/** Find servers where this member has a saved profile in the current silo. */
export async function readOwnConnectionServers(db: ProjectionQuery, silo: string,
  memberId: string)
{
  const deadline = performance.now() + pageTimeoutMs;
  const result = await db.query<z.input<typeof serverSchema>>(`SELECT DISTINCT server_id FROM connection_profiles
    WHERE silo = $1 AND member_id = $2`, [silo, memberId], { deadline });
  const servers = new Set<string>();
  for (const raw of result.rows) {
    const row = serverSchema.parse(raw);
    servers.add(row.server_id);
  }
  return servers;
}

/** Include verified and unverified profiles when the member asks for saved accounts. */
function matchesStatus(status: Metadata['status'], filter: Query['status'])
{
  if (filter === ProfileFilter.All)
  {
    return true;
  }
  if (filter === ProfileFilter.Saved)
  {
    return status === ConnectionSelectionStatus.SavedUnverified ||
      status === ConnectionSelectionStatus.Verified;
  }
  return status === ConnectionSelectionStatus.Unavailable;
}

/** Read one account choice stream within the caller’s deadline. Check access before returning it. */
export function readSelectionHistory(
  options: Pick<GroupOptions, 'store' | 'silo'>, memberId: string, serverId: string, deadline: number,
)
{
  return history(options.store,
    `connection-selection-${memberId}-${serverId}`, options.silo, deadline);
}

/** Read the current status and personal selection for each indexed profile. */
async function profileRows(options: GroupOptions, memberId: string, serverId: string,
  page: ProfilePage, deadline: number)
{
  const { query, candidates } = page;
  const selectedRows = await readSelectionHistory(options, memberId, serverId, deadline);
  const selection = foldConnectionSelection(selectedRows).selected;
  const rows: ProfileRow[] = [];
  for (const entry of candidates.slice(0, query.limit)) {
    const reference = { userId: memberId, serverId, profileId: entry.profile_id };
    const metadata = await loadPersonalProfileMetadata(options.store, options.silo, reference);
    if (!metadata || !matchesStatus(metadata.status, query.status))
    {
      continue;
    }
    const selected = selection?.action === ProfileAction.Select &&
      selection.ownerKind !== ConnectionOwner.Company &&
      selection.profileId === entry.profile_id;
    const row: ProfileRow = { ...metadata, ownerKind: ConnectionOwner.Personal, selected };
    rows.push(row);
  }
  return rows;
}

/** Reject a page if a new profile is still missing from its index. */
async function requireIndexedCreations(options: GroupOptions, checkpoint: number,
  position: number, deadline: number)
{
  if (checkpoint >= position)
  {
    return;
  }
  // Only creations add inventory rows. Read current consent and status from exact histories.
  for await (const row of options.store.readStream('connection-*', checkpoint + 1, deadline)) {
    if (row.sequence > position)
    {
      break;
    }
    if (row.event.silo === options.silo && personalConnectionCreation(row.event)) {
      throw new Error('Profile list unavailable');
    }
  }
}

/** Bind the page to the current profile history and projection generation. */
async function loadPage(options: GroupOptions, memberId: string, serverId: string,
  query: Query, secret: string)
{
  const deadline = performance.now() + pageTimeoutMs;
  const position = await options.store.head(profileStreams, deadline);
  const progress = await options.db.query<z.input<typeof progressSchema>>(`SELECT sequence, generation
    FROM projection_checkpoints JOIN projection_generations USING (name)
    WHERE name = '${connectionProfileCheckpoint}'`, [], { deadline });
  const checkpoint = progressSchema.parse(progress.rows[0]);
  await requireIndexedCreations(options, checkpoint.sequence, position, deadline);
  const identity = [listPurpose, options.silo, memberId, serverId,
    query.limit, query.status, position];
  const cursor = conversationListCursor(secret, identity, query.cursor);
  let after = 0;
  if (query.cursor !== undefined) {
    if (cursor.before[0] !== checkpoint.generation)
    {
      throw new ConversationListChanged();
    }
    after = cursor.before[1];
  }
  const result = await options.db.query<z.input<typeof candidateSchema>>(`SELECT profile_id, position
    FROM connection_profiles
    WHERE silo = $1 AND member_id = $2 AND server_id = $3 AND position > $4
    ORDER BY position LIMIT $5`,
  [options.silo, memberId, serverId, after, query.limit + 1], { deadline });
  const candidates = candidateRows.parse(result.rows);
  const page = { query, candidates };
  const rows = await profileRows(options, memberId, serverId, page, deadline);
  const current = await options.store.head(profileStreams, deadline);
  if (current !== position)
  {
    throw new ConversationListChanged();
  }
  let next: string | null = null;
  if (candidates.length > query.limit) {
    const last = candidates[query.limit - 1];
    if (!last)
    {
      throw new ConversationListChanged();
    }
    next = cursor.next([checkpoint.generation, last.position]);
  }
  return { rows, next, generation: checkpoint.generation, sequence: position,
    complete: next === null && rows.length === candidates.length };
}

/** List only event-backed personal profiles for the signed-in member. */
export async function readOwnConnectionList(options: GroupOptions, memberId: string,
  serverId: string, query: Query, secret: string)
{
  try
  {
    return await loadPage(options, memberId, serverId, query, secret);
  }
  finally
  {
    // A refusal takes precedence over an empty page or a failed history read.
    await readActiveMember(options.store, options.binding, memberId);
  }
}
