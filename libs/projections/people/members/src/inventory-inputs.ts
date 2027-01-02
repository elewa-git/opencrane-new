/** @file Find the saved histories needed to review a departing member’s responsibilities. */
import { TeamMembershipEvent } from '@opencrane/events-people-membership';
import type { Query } from '@opencrane/projections/db';

import { categoryNames, inventoryLink, inventoryCategories } from './models/inventory-categories.model.ts';
import type { InventoryCategory } from './models/inventory-categories.model.ts';

/** Refuse a review that covers more histories of one kind than this. */
const maximumSubjectsPerCategory = 100;

/** Refuse a review that needs more history links than this. */
const maximumHistoryRows = 10_000;

/** Refuse a review whose teams include more people than this. */
const maximumPeople = 500;

// Request one extra row so an incomplete review can be refused.
const historyReadLimit = maximumHistoryRows + 1;

const subjectReadLimit = maximumSubjectsPerCategory + 1;

/** Name a history and its latest position. */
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
