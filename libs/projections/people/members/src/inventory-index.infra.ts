/**
 * @file Record which histories mention each member, team or assistant.
 *
 * The member projection updates this index with every event. A departure review can then find the
 * relevant histories without reading the whole event log.
 */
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
import type { Query } from '@opencrane/projections/db';

import { inventoryLink, inventoryCategories } from './models/inventory-categories.model.ts';

/** Recognise streams that record people joining and leaving chats. */
const participationCategory = 'participation';

/** Recognise events that add or remove a team member. */
const membershipPrefix = 'team.member_';

/** Recognise events that give or remove access. */
const grantPrefix = 'grant.';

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
