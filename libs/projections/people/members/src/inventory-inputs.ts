/** @file Locate the saved histories needed to review a departing member’s responsibilities. */

import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { isComputerLifecycle } from '@opencrane/events-computers/lifecycle';
import { conversationPreferenceStream } from '@opencrane/events-conversations/identity';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { TeamMembershipEvent } from '@opencrane/events-people-membership';

import type { Query } from '@opencrane/projections/db';

// Keep these stream prefixes in the order used for a departure review.
const categoryNames = {
  Team: 'team',
  Assistant: 'assistant',
  Grant: 'grant',
  Routine: 'routine',
  Connection: 'connection',
  Computer: 'computer',
} as const;
type InventoryCategory = typeof categoryNames[keyof typeof categoryNames];

/** List the histories whose latest position can change a member’s departure review. */
export const inventoryCategories: string[] = Object.values(categoryNames);

const participationCategory = 'participation';
const membershipPrefix = 'team.member_';
const grantPrefix = 'grant.';
/** Distinguish a conversation history link from the latest position of an indexed stream. */
const inventoryLink = {
  History: 'history',
  Stream: 'stream',
} as const;
const maximumSubjectsPerCategory = 100;
const maximumHistoryRows = 10_000;
const maximumPeople = 500;
// Request one extra row so an incomplete review can be refused.
const historyReadLimit = maximumHistoryRows + 1;
const subjectReadLimit = maximumSubjectsPerCategory + 1;

/** Prepare the link index and its replay checkpoint before processing members. */
export async function createInventoryInputs(db: Query, table: string)
{
  await db.query(`CREATE TABLE IF NOT EXISTS ${table} (
    silo TEXT NOT NULL, subject TEXT NOT NULL, category TEXT NOT NULL,
    link_kind TEXT NOT NULL, link_id TEXT NOT NULL, event_type TEXT NOT NULL,
    position BIGINT NOT NULL, event_id TEXT NOT NULL,
    PRIMARY KEY (silo, subject, link_kind, link_id))`);
  await db.query(`CREATE TABLE IF NOT EXISTS ${table}_backfill (
    version INTEGER PRIMARY KEY, completed BOOLEAN NOT NULL,
    subject_count BIGINT NOT NULL, participation_position BIGINT NOT NULL)`);
  await db.query(`INSERT INTO ${table}_backfill VALUES (1, false, 0, 0)
    ON CONFLICT DO NOTHING`);
  await db.query(`CREATE INDEX IF NOT EXISTS ${table}_links
    ON ${table} (silo, category, link_kind, link_id, subject)`);
  await db.query(`CREATE INDEX IF NOT EXISTS ${table}_history
    ON ${table} (silo, link_id, subject) WHERE link_kind = '${inventoryLink.History}'`);
}

/** Reject a required inventory link if the saved field is absent or has the wrong type. */
function field(data: EventPayload, name: string): string
{
  if (typeof data !== 'object' || data === null) {
    throw new Error('Inventory data unavailable');
  }
  const value = data[name];
  if (typeof value !== 'string') {
    throw new Error('Inventory link unavailable');
  }
  return value;
}

/** Retain each affected history so a later departure review can find previous owners. */
function links(event: EventEnvelope): [string, string][]
{
  const data = event.data;
  if (typeof data !== 'object' || data === null) {
    throw new Error('Inventory data unavailable');
  }
  if (event.type === ConversationEventType.Created) {
    const created = conversationCreatedDataSchema.parse(data);
    let participants = [created.createdBy];
    if (created.mode === ConversationMode.Group) {
      participants = created.participantIds;
    }
    /** Associate each original participant with this conversation. */
    function historyLink(memberId: string): [string, string]
    {
      return [inventoryLink.History, memberId];
    }
    return participants.map(historyLink);
  }
  if (event.type === ConversationEventType.ParticipantAdded ||
      event.type === ConversationEventType.ParticipantRemoved) {
    return [[inventoryLink.History, field(data, 'participantId')]];
  }
  if (event.type.startsWith(membershipPrefix)) {
    return [[GranteeKind.Member, field(data, 'memberId')]];
  }
  if (event.type === AssistantEventType.Created) {
    const personal = field(data, 'kind') === AssistantKind.Personal;
    const kind = personal ? GranteeKind.Member : GranteeKind.Team;
    return [[kind, field(data, 'ownerId')]];
  }
  if (event.type.startsWith(grantPrefix)) {
    const granteeId = field(data, 'granteeId');
    const granteeKind = data['granteeKind'];
    if (typeof granteeKind === 'string') {
      return [[granteeKind, granteeId]];
    }
    // Keep all old revoke targets until their permission receipts have arrived.
    return [
      [GranteeKind.Member, granteeId],
      [GranteeKind.Team, granteeId],
      [GranteeKind.Assistant, granteeId],
    ];
  }
  if (isComputerLifecycle(event.type)) {
    return [[GranteeKind.Assistant, field(data, 'assistantId')]];
  }
  return [];
}

/** Index a saved change once per subject and update each affected membership link. */
export async function applyInventoryInput(db: Query, table: string,
  event: EventEnvelope, position: number)
{
  let category = event.subject.slice(0, event.subject.indexOf('-'));
  if (event.subject.startsWith(`${conversationPreferenceStream}-`)) {
    category = conversationPreferenceStream;
  }
  // Count each saved subject once. Ordinary messages do not change this count.
  const inserted = await db.query<{ subject: string }>(`INSERT INTO ${table}
    VALUES ($1, $2, $3, '${inventoryLink.Stream}', '', $4, $5, $6)
    ON CONFLICT DO NOTHING RETURNING subject`,
  [event.silo, event.subject, category, event.type, position, event.id]);
  if (inserted.rows.length > 0) {
    await db.query(`UPDATE ${table}_backfill SET subject_count = subject_count + 1
      WHERE version = 1`);
  }
  if (category === participationCategory) {
    await db.query(`UPDATE ${table}_backfill SET participation_position = $1 WHERE version = 1`,
      [position]);
  }
  const recordedLinks = links(event);
  if (inventoryCategories.includes(category)) {
    recordedLinks.push([inventoryLink.Stream, '']);
  }
  for (const [kind, id] of recordedLinks) {
    await db.query(`INSERT INTO ${table} VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (silo, subject, link_kind, link_id) DO UPDATE
      SET event_type = $6, position = $7, event_id = $8`,
    [event.silo, event.subject, category, kind, id, event.type, position, event.id]);
  }
}

type Reference = { subject: string; position: string };

/** Find a member’s direct and inherited histories with one extra row to detect overflow. */
async function linkedSubjects(db: Query, silo: string, category: InventoryCategory,
  memberId: string, groupIds: string[], assistantIds: string[])
{
  const result = await db.query<{ subject: string }>(`SELECT DISTINCT subject
    FROM inventory_inputs WHERE silo = $1 AND category = $2 AND (
      (link_kind = 'member' AND link_id = $3) OR
      (link_kind = 'team' AND link_id = ANY($4::text[])) OR
      (link_kind = 'assistant' AND link_id = ANY($5::text[])))
    ORDER BY subject LIMIT ${subjectReadLimit}`,
  [silo, category, memberId, groupIds, assistantIds]);
  /** Return the stream name needed to find its full history. */
  function subject(row: { subject: string })
  {
    return row.subject;
  }
  return result.rows.map(subject);
}

/** Remove a known stream prefix to look up resources linked to the same owners. */
function entityIds(subjects: string[], prefix: string)
{
  /** Take only the identifier that follows this stream’s prefix. */
  function id(subject: string)
  {
    return subject.slice(prefix.length);
  }
  return subjects.map(id);
}

/** Refuse an incomplete departure review if the team histories exceed either lookup limit. */
async function expandedPeopleWithinLimit(db: Query, silo: string, subjects: string[])
{
  const result = await db.query<{ link_id: string }>(`SELECT link_id
    FROM inventory_inputs WHERE silo = $1 AND subject = ANY($2::text[])
      AND link_kind = 'member' AND event_type = $3
    ORDER BY subject, link_id LIMIT ${historyReadLimit}`, [silo, subjects, TeamMembershipEvent.Added]);
  // Keep the index read inside the same record limit as the saved histories.
  if (result.rows.length > maximumHistoryRows) {
    return false;
  }
  const people = new Set<string>();
  for (const row of result.rows) {
    people.add(row.link_id);
    if (people.size > maximumPeople) {
      return false;
    }
  }
  return true;
}

/** Keep removed memberships and revoked grants discoverable when the visible list is empty. */
export async function readInventoryReferences(db: Query, silo: string, memberId: string,
  options: { excludeRoutines?: boolean } = {})
{
  const empty: Reference[] = [];
  const teams = await linkedSubjects(db, silo, categoryNames.Team, memberId, [], []);
  if (teams.length > maximumSubjectsPerCategory) {
    return { references: empty, complete: false };
  }
  const peopleWithinLimit = await expandedPeopleWithinLimit(db, silo, teams);
  if (!peopleWithinLimit) {
    return { references: empty, complete: false };
  }
  const groupIds = entityIds(teams, 'team-');
  // Include old ownership that used the member id where a group id was expected.
  const owners = [...groupIds, memberId];
  const assistants = await linkedSubjects(db, silo, categoryNames.Assistant, memberId, owners, []);
  if (assistants.length > maximumSubjectsPerCategory) {
    return { references: empty, complete: false };
  }
  const assistantIds = entityIds(assistants, 'assistant-');
  const grants = await linkedSubjects(db, silo, categoryNames.Grant, memberId, groupIds, assistantIds);
  if (grants.length > maximumSubjectsPerCategory) {
    return { references: empty, complete: false };
  }
  const computers = await linkedSubjects(db, silo, categoryNames.Computer, memberId, [], assistantIds);
  if (computers.length > maximumSubjectsPerCategory) {
    return { references: empty, complete: false };
  }
  const subjects = [...teams, ...assistants, ...grants, ...computers];
  const unsupportedCategories: InventoryCategory[] = [categoryNames.Connection];
  if (!options.excludeRoutines)
    unsupportedCategories.push(categoryNames.Routine);
  const result = await db.query<Reference & { category: string }>(`SELECT subject, position, category
    FROM inventory_inputs WHERE silo = $1 AND link_kind = '${inventoryLink.Stream}'
      AND (subject = ANY($2::text[]) OR category = ANY($3::text[]))
    ORDER BY subject LIMIT ${historyReadLimit}`, [silo, subjects, unsupportedCategories]);
  if (result.rows.length > maximumHistoryRows) {
    return { references: empty, complete: false };
  }
  const totals = new Map<string, number>();
  const references: Reference[] = [];
  for (const row of result.rows) {
    const total = (totals.get(row.category) ?? 0) + 1;
    if (total > maximumSubjectsPerCategory) {
      return { references, complete: false };
    }
    totals.set(row.category, total);
    const reference = { subject: row.subject, position: row.position };
    references.push(reference);
  }
  return { references, complete: true };
}

/** Refuse a review without the current replay generation and a record of its progress. */
export async function inventoryIndexState(db: Query)
{
  const result = await db.query<{ generation: string; backfilled: boolean;
    subject_count: string; participation_position: string }>(`SELECT g.generation,
    b.completed AS backfilled, b.subject_count, b.participation_position
    FROM projection_generations g JOIN projection_checkpoints c ON c.name = g.name
    JOIN inventory_inputs_backfill b ON b.version = 1
    WHERE g.name = 'members'`);
  const metadata = result.rows[0];
  if (!metadata) {
    throw new Error('Inventory checkpoint unavailable');
  }
  return { generation: Number(metadata.generation), backfilled: metadata.backfilled,
    subjectCount: Number(metadata.subject_count),
    participationPosition: Number(metadata.participation_position) };
}

/** Return the latest saved position per category alongside the current replay state. */
export async function inventoryCategoryPositions(db: Query, silo: string,
  options: { excludeRoutines?: boolean } = {})
{
  const metadata = await inventoryIndexState(db);
  /** Respect the caller’s separate check for routine history. */
  function included(category: string)
  {
    return category !== categoryNames.Routine || !options.excludeRoutines;
  }
  const categories = inventoryCategories.filter(included);
  const result = await db.query<{ category: string; position: string }>(`SELECT category,
    max(position) AS position FROM inventory_inputs WHERE silo = $1 AND link_kind = '${inventoryLink.Stream}'
      AND category = ANY($2::text[])
    GROUP BY category ORDER BY category`, [silo, categories]);
  const positions: Record<string, number> = {};
  for (const row of result.rows) {
    positions[`${row.category}-*`] = Number(row.position);
  }
  return { positions, ...metadata };
}

/** Find the latest participation records for a person, with one extra row to detect overflow. */
export async function inventoryHistoryInputs(db: Query, silo: string, memberId: string)
{
  const result = await db.query<{ event_id: string; position: string }>(`SELECT event_id, position
    FROM inventory_inputs WHERE silo = $1 AND link_kind = '${inventoryLink.History}' AND link_id = $2
    ORDER BY subject LIMIT ${historyReadLimit}`, [silo, memberId]);
  return result.rows;
}
