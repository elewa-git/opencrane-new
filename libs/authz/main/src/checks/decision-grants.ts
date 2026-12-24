/** @file Recover grant receipts and identify the teams whose access must be checked. */
import { z } from 'zod';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { grantStream } from '../members.ts';
import { readStreamSummary, type EventStore, type StoredEvent, type SummaryKind }
  from '@opencrane/event-store';
import { legacyIdentifierTextSchema } from '@opencrane/events-grants/legacy-identifier';
import { data, readEventFields } from '@opencrane/events-envelope/fields';

/** Distinguish revocations with no earlier team grant when restoring a compact receipt. */
const grantActions = { given: 0, revoked: 1, revokedWithoutEarlierGrant: 2 } as const;
const compactGrantSchema = z.tuple([z.string(), z.number(), z.union([
  z.literal(grantActions.given), z.literal(grantActions.revoked),
  z.literal(grantActions.revokedWithoutEarlierGrant),
])]);

const savedResource = z.object({
  resourceId: legacyIdentifierTextSchema,
  resourceType: z.literal('model'),
});

// Older events can lack an actor or a grantee kind. Read only what the summary needs.
const savedGrantee = z.object({
  granteeId: legacyIdentifierTextSchema,
  granteeKind: z.string().optional().catch(undefined),
});

interface GrantSummary {
  latest: Map<string, Map<string, string>>;
  bytes: number;
}

export interface DecisionGrantRow {
  sequence: number;
  event: Pick<EventEnvelope, 'id' | 'type' | 'silo' | 'subject' | 'data'>;
}

export type DecisionGrants = Awaited<ReturnType<typeof readDecisionGrants>>;

/** Start a separate summary for each model grant stream. */
function emptyGrants(): GrantSummary {
  return { latest: new Map<string, Map<string, string>>(), bytes: 256 };
}

/** Check the saved receipt, position and action before using them. */
function decodeGrant(encoded: string)
{
  return compactGrantSchema.parse(JSON.parse(encoded));
}

/** Include extra storage for identifiers longer than a UUID. */
function recordSize(granteeId: string, encoded: string) {
  const extraIdBytes = Math.max(0, Buffer.byteLength(granteeId) - 36);
  const extraRecordBytes = Math.max(0, Buffer.byteLength(encoded) - 51);
  return 160 + (extraIdBytes + extraRecordBytes) * 2;
}

/** Keep the latest receipt per grantee without losing earlier team membership. */
function saveGrant(summary: GrantSummary, row: StoredEvent, kind: string, granteeId: string) {
  let grantees = summary.latest.get(kind);
  if (!grantees) {
    grantees = new Map<string, string>();
    summary.latest.set(kind, grantees);
  }
  const previous = grantees.get(granteeId);
  let action: number = grantActions.given;
  if (row.event.type === 'grant.revoked') {
    action = grantActions.revoked;
    if (kind === 'team' && (!previous ||
        decodeGrant(previous)[2] === grantActions.revokedWithoutEarlierGrant)) {
      action = grantActions.revokedWithoutEarlierGrant;
    }
  }
  // Store the receipt id, position and action as one string to avoid keeping event objects.
  // Keep previously granted teams known even after revocation, while IAM may still allow them.
  const encoded = JSON.stringify([row.event.id, row.sequence, action]);
  if (previous) summary.bytes -= recordSize(granteeId, previous);
  grantees.set(granteeId, encoded);
  summary.bytes += recordSize(granteeId, encoded);
}

/** Apply only grants and revocations for the model named by this stream. */
function addGrant(summary: GrantSummary, row: StoredEvent)
{
  if (row.event.type !== 'grant.given' && row.event.type !== 'grant.revoked')
    return;

  const resource = readEventFields(row.event, savedResource);
  // Refuse the wrong stream before interpreting a possibly malformed grantee.
  if (!resource.success || grantStream('model', resource.data.resourceId) !== row.event.subject)
    throw new Error('Authority changed');

  const grantee = readEventFields(row.event, savedGrantee);
  if (!grantee.success)
    throw grantee.error;

  const { granteeId, granteeKind } = grantee.data;
  if (granteeKind !== undefined)
  {
    saveGrant(summary, row, granteeKind, granteeId);
    return;
  }
  // Apply legacy revocations to all three identity kinds, as the permissions service does.
  for (const kind of ['member', 'assistant', 'team'])
  {
    saveGrant(summary, row, kind, granteeId);
  }
}

/** Report the estimated space used by the retained grant records. */
function grantSize(summary: GrantSummary) {
  return summary.bytes;
}

/** Return grants in the order in which the log accepted them. */
function bySequence(left: DecisionGrantRow, right: DecisionGrantRow) {
  return left.sequence - right.sequence;
}

const decisionGrantSummary: SummaryKind<GrantSummary> = {
  name: 'decision-grants', keep: 64, empty: emptyGrants, add: addGrant,
  budget: { limit: 16 * 1024 * 1024, size: grantSize },
};

/** Capture the log position before reading so later changes can be checked again. */
export async function readDecisionGrants(store: Pick<EventStore, 'head' | 'readStream' | 'clock'>,
  silo: string, modelId: string, deadline: number) {
  const subject = grantStream('model', modelId);
  const capturedPosition = await store.head(undefined, deadline);
  /** Return only grants visible at the captured position and retain known teams. */
  function takeGrants(summary: GrantSummary, sequence: number) {
    const grants: DecisionGrantRow[] = [];
    const teamGrantees = new Set<string>();
    for (const [granteeKind, grantees] of summary.latest) {
      for (const [granteeId, encoded] of grantees) {
        const [id, position, action] = decodeGrant(encoded);
        if (granteeKind === 'team' && action !== grantActions.revokedWithoutEarlierGrant) {
          teamGrantees.add(`team-${granteeId}`);
        }
        if (position > capturedPosition) continue;
        let type = 'grant.given';
        if (action !== grantActions.given) type = 'grant.revoked';
        const fields = { resourceType: 'model', resourceId: modelId, granteeKind, granteeId };
        const event = { id, type, silo, subject, data: fields };
        const row = { sequence: position, event };
        grants.push(row);
      }
    }
    grants.sort(bySequence);
    return { grants, sequence, teamGrantees };
  }
  const summary = await readStreamSummary(store, silo, subject,
    decisionGrantSummary, deadline, takeGrants);
  const currentPosition = await store.head(subject, deadline);
  if (currentPosition < summary.sequence) throw new Error('Authority changed');
  // Recheck from the earlier position so changes saved during catch-up cannot be missed.
  return { subject, sequence: capturedPosition, rows: summary.grants,
    teamGrantees: summary.teamGrantees };
}

/** Find the teams that can change access for this request. */
export function authorityTeams(rows: DecisionGrantRow[], silo: string) {
  // Only the assistant's owner and current resource grantees can supply team authority.
  const teams = new Set<string>();
  const grants = new Map<string, Record<string, unknown>>();
  for (const { event } of rows) {
    if (event.silo !== silo) continue;
    const d = data(event);
    if (event.type === 'assistant.created' && d['kind'] === 'team') teams.add(`team-${String(d['ownerId'])}`);
    if (event.type === 'grant.given' && d['granteeKind'] === 'team') {
      grants.set(String(d['granteeId']), d);
    }
    if (event.type === 'grant.revoked' &&
        (d['granteeKind'] === undefined || d['granteeKind'] === 'team')) {
      grants.delete(String(d['granteeId']));
    }
  }
  for (const d of grants.values()) if (d['granteeKind'] === 'team') teams.add(`team-${String(d['granteeId'])}`);
  return teams;
}

/** Include previously granted teams while permission changes may still be pending. */
export function grantReceiptGrantees(rows: DecisionGrantRow[], requester: string, assistant: string,
  forDecision: boolean, teamGrantees?: ReadonlySet<string>) {
  if (!forDecision) return undefined;
  const grantees = new Set([`member-${requester}`, `assistant-${assistant}`]);
  if (teamGrantees) {
    for (const subject of teamGrantees) grantees.add(subject);
  }
  for (const { event } of rows) {
    const fields = data(event);
    // Keep teams whose grants were revoked too. The permissions service may
    // still allow the old grant until it applies the revocation.
    if (event.type === 'grant.given' && fields['granteeKind'] === 'team') {
      grantees.add(`team-${String(fields['granteeId'])}`);
    }
  }
  return grantees;
}

/** Check the grantee against all applicable identity kinds. */
export function matchesGrantKind(fields: Record<string, unknown>, grantees: Set<string>) {
  const id = String(fields['granteeId']);
  const kind = fields['granteeKind'];
  if (typeof kind === 'string') {
    return grantees.has(`${kind}-${id}`);
  }
  if (kind !== undefined) return false;
  for (const kind of ['member', 'team', 'assistant']) {
    if (grantees.has(`${kind}-${id}`)) return true;
  }
  return false;
}
