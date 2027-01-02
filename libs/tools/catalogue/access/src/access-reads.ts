/**
 * @file Show an administrator who has been granted a tool server.
 * Each grant is checked against its original event, so a stale table cannot show a grant as
 * current.
 */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { inventoryIndexState } from '@opencrane/projections-people-members/inventory';
import { readToolGrantReferences } from '@opencrane/projections-models-access';
import { modelAccessGrantSchema } from '@opencrane/protocol-models-access';
import type { GroupOptions } from '@opencrane/people-groups/options';

const id = recordIdSchema;
/** Accept only a valid tool server id from the web address. */
const parameters = z.strictObject({ serverId: id });
const registration = z.object({ serverId: id });
const sources = { member: 'direct', team: 'group', assistant: 'assistant' } as const;
const toolGrantSchema = modelAccessGrantSchema.extend({
  membershipStatus: z.enum(['joined', 'invited', 'departed', 'unknown']).nullable(),
});

/** Retain the saved grant when a member leaves the organisation. */
function membershipStatus(reference: Awaited<ReturnType<typeof readToolGrantReferences>>[number]) {
  if (reference.granteeKind !== 'member') {
    return null;
  }
  if (reference.membershipStatus === 'removed') {
    return 'departed';
  }
  if (reference.membershipStatus === 'joined' || reference.membershipStatus === 'invited') {
    return reference.membershipStatus;
  }
  return 'unknown';
}

/** Check the first event for this silo before looking up a tool server. */
async function registered(options: GroupOptions, serverId: string, deadline: number) {
  // Read only the first server event. Registration does not grant tool use.
  for await (const row of options.store.readStream(`mcp-${serverId}`, 1, deadline)) {
    return row.event.silo === options.silo && row.event.type === 'mcp.server_registered' &&
      registration.parse(row.event.data).serverId === serverId;
  }
  return false;
}

/** Report current content only after all three projections have caught up. */
async function progress(options: GroupOptions, deadline: number) {
  const position = await options.store.head(undefined, deadline);
  const result = await options.db.query<{ sequence: string; count: number }>(
    `SELECT MIN(sequence) AS sequence, COUNT(*)::int AS count FROM projection_checkpoints
      WHERE name = ANY($1::text[])`, [['members', 'groups', 'model-access']]);
  const index = await inventoryIndexState(options.db);
  const sequence = Number(result.rows[0]?.sequence ?? 0);
  const current = index.backfilled && result.rows[0]?.count === 3 && sequence >= position;
  const content = current ? 'current' as const : 'applying' as const;
  return { content, sequence };
}

/** Verify each saved grant against the original event before reporting its status. */
async function grantRow(options: GroupOptions, serverId: string,
  reference: Awaited<ReturnType<typeof readToolGrantReferences>>[number], deadline: number) {
  const sequence = Number(reference.position);
  const subject = grantStream('mcp_server', serverId);
  const saved = await readEventAt(options.store, subject, sequence, deadline);
  if (!saved || saved.event.silo !== options.silo || saved.event.id !== reference.eventId ||
      !['grant.given', 'grant.revoked'].includes(saved.event.type)) {
    throw new Error('Grant reference unavailable');
  }
  const given = saved.event.type === 'grant.given';
  const fields = given ? grantGivenDataSchema.parse(saved.event.data)
    : grantRevokedDataSchema.parse(saved.event.data);
  if (fields.resourceType !== 'mcp_server' || fields.resourceId !== serverId ||
      fields.granteeId !== reference.granteeId ||
      fields.granteeKind && fields.granteeKind !== reference.granteeKind) {
    throw new Error('Grant reference mismatch');
  }
  const applied = await memberAuthorisation(options.binding).applied(saved.event.id);
  const row = { granteeKind: reference.granteeKind, granteeId: reference.granteeId,
    displayName: reference.displayName, source: sources[reference.granteeKind],
    membershipStatus: membershipStatus(reference),
    state: given ? 'granted' : 'revoked', eventId: saved.event.id, eventTime: saved.event.time,
    sequence, projection: 'current' };
  return { ...toolGrantSchema.parse(row), iam: applied ? 'current' : 'applying' };
}

/** Withhold the total when the available grants do not cover the full audience. */
export async function loadToolAccess(options: GroupOptions, serverId: string, deadline: number) {
  const subject = grantStream('mcp_server', serverId);
  const expectedSequence = await options.store.head(subject, deadline);
  const projection = await progress(options, deadline);
  const references = await readToolGrantReferences(options.db, options.silo, subject);
  let iam = 'current';
  const grants = [];
  for (const reference of references.slice(0, 100)) {
    const row = await grantRow(options, serverId, reference, deadline);
    if (row.sequence > expectedSequence) projection.content = 'applying';
    row.projection = projection.content;
    if (row.iam !== 'current') iam = 'applying';
    grants.push(row);
  }
  const complete = projection.content === 'current' && references.length <= 100;
  if (!complete) iam = 'applying';
  const response = { serverId, expectedSequence, loadedAt: new Date().toISOString(),
    canManage: true, grants, complete, grantTotal: complete ? grants.length : null,
    projection: { ...projection, iam } };
  return response;
}

export { parameters, registered, progress };
