/** @file Rebuild the publication history and match each review to Gateway's receipt. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { z } from 'zod';
import { gatewayConfigurationSchema, gatewayObservationSchema } from '@opencrane/events-tools-gateway';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { losslessJson } from '@opencrane/events-json';
import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { Query } from '@opencrane/projections/db';
import { isToolPolicyAvailable, isToolReviewCurrent } from '@opencrane/projections-tools-policy';

const types = new Set(['gateway.configuration_requested', 'gateway.configuration_observed',
  ToolReviewEventType.Published, ToolReviewEventType.Unpublished,
  ToolRegistrationEventType.Registered]);
const identifier = recordIdSchema;
const unknown = { status: 'unknown', stage: 'read', reason: 'unavailable' };
type Configuration = z.infer<typeof gatewayConfigurationSchema>;
type Observation = z.infer<typeof gatewayObservationSchema>;
type Member = Configuration['members'][number];
/** Keep the original JSON until the matching policy or receipt schema checks it. */
type Row = {
  type: string;
  data: z.core.util.JSONType;
  time: string;
  position: string;
};

/** Prepare the replay table and indexes for lookups by server or command. */
export async function createPublicationRecords(db: Query, table: string) {
  await db.query(`CREATE TABLE IF NOT EXISTS ${table} (
    silo TEXT NOT NULL, subject TEXT NOT NULL, type TEXT NOT NULL, command_id TEXT,
    position BIGINT NOT NULL, time TEXT NOT NULL, data JSONB NOT NULL,
    PRIMARY KEY (silo, position))`);
  await db.query(`CREATE INDEX IF NOT EXISTS ${table}_subject
    ON ${table} (silo, subject, type, position DESC)`);
  await db.query(`CREATE INDEX IF NOT EXISTS ${table}_command ON ${table} (silo, command_id)`);
}

/** Save publication evidence once per position. Omit private registration addresses. */
export async function applyPublicationRecord(db: Query, table: string,
  event: EventEnvelope, position: number) {
  if (!types.has(event.type)) return;
  let data = getEventDefinition(event.type)!.dataSchema.parse(event.data);
  if (event.type === ToolRegistrationEventType.Registered) {
    // Keep the original command's type without copying its address or image locator.
    const fields = z.object({ serverId: z.string(), kind: z.string() });
    const registration = fields.parse(data);
    data = registration;
  }
  const values = [event.silo, event.subject, event.type, event.commandId,
    position, event.time, JSON.stringify(data)];
  await db.query(`INSERT INTO ${table} VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT DO NOTHING`, values);
}

/** Stop waiting for a publication lookup after ten seconds and release the timer. */
async function boundedRead<Result>(work: () => Promise<Result>): Promise<Result> {
  /** Start the timer when the read begins so slow queries share one deadline. */
  function expired(_resolve: (value: never) => void, reject: (reason: Error) => void) {
    /** Reject the pending read so callers can report an unavailable result. */
    function timeout() {
      reject(new Error('Publication read unavailable'));
    }
    timer = setTimeout(timeout, 10_000);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>(expired);
  try {
    return await Promise.race([work(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Check a server’s publication and return an uncertain result if the lookup fails. */
export async function readPublication(db: Query, silo: string, serverId: string,
  now = new Date()) {
  identifier.parse(serverId);
  /** Read one snapshot so an older receipt cannot confirm a newer publication. */
  async function read() {
    const result = await db.query<Row>(`SELECT 'policy' AS type, policy AS data,
      changed_at AS time, position::text FROM mcp_catalogue WHERE silo = $1 AND server_id = $2
      UNION ALL
      (SELECT DISTINCT ON (type) type, data, time, position::text
        FROM mcp_publication_records records WHERE silo = $1 AND subject IN ($3, $4)
        ORDER BY type, records.position DESC)`, [silo, serverId, `mcp-${serverId}`, `gateway-config-${silo}`]);
    return publicationStatus(result.rows, serverId, now);
  }
  try {
    return await boundedRead(read);
  } catch {
    return unknown;
  }
}

/** Find the current result of a publication or withdrawal by its saved command. */
export async function publicationChange(db: Query, silo: string, commandId: string,
  now = new Date()) {
  identifier.parse(commandId);
  /** Require a single publication or withdrawal record before looking up the server. */
  async function read() {
    const result = await db.query<Row>(`SELECT type, data, time, position::text
      FROM mcp_publication_records records WHERE silo = $1 AND command_id = $2
      ORDER BY records.position`,
    [silo, commandId]);
    // Leave hosted recovery on its existing event-type-checked path, including projection lag.
    if (result.rows.length === 0) return null;
    if (result.rows.length !== 1) return unknown;
    const original = result.rows[0]!;
    if (original.type === ToolRegistrationEventType.Registered)
      return null;
    if (original.type !== ToolReviewEventType.Published &&
        original.type !== ToolReviewEventType.Unpublished) {
      return unknown;
    }
    const data = z.object({ serverId: identifier }).parse(original.data);
    return readPublication(db, silo, data.serverId, now);
  }
  try {
    return await boundedRead(read);
  } catch {
    return unknown;
  }
}

/** Find one kind of evidence in the latest records returned by the query. */
function rowOfType(rows: Row[], type: string) {
  /** Select the event or policy requested by the publication check. */
  function matches(row: Row) {
    return row.type === type;
  }
  return rows.find(matches);
}

/** Compare the current policy and Gateway receipts before reporting that a tool is ready. */
function publicationStatus(rows: Row[], serverId: string, now: Date) {
  const policyRow = rowOfType(rows, 'policy');
  const policy = policyRow && toolPolicySchema.parse(policyRow.data);
  const intent = policy?.publication;
  if (!policy || !intent) return { status: 'disabled' };
  const published = rowOfType(rows, ToolReviewEventType.Published);
  if (!published) return unknown;
  const withdrawn = rowOfType(rows, ToolReviewEventType.Unpublished);
  if (withdrawn && Number(withdrawn.position) > Number(published.position)) {
    return { status: 'disabled' };
  }
  const base = { changeRef: intent.commandId, fragmentDigest: intent.fragmentDigest,
    requestedAt: published.time };
  const requested = rowOfType(rows, 'gateway.configuration_requested');
  if (!requested) {
    return { ...base, status: 'applying', stage: 'preparation', reason: 'not_prepared' };
  }
  const record = gatewayConfigurationSchema.parse(requested.data);
  /** Require this server and this exact publication command in the saved configuration. */
  function matchesServer(member: Member) {
    return member.entry.serverId === serverId && member.changeRef === intent?.commandId;
  }
  const member = record.members.find(matchesServer);
  if (!member || !currentMember(policy, record, member)) {
    return { ...base, status: 'applying', stage: 'preparation', reason: 'not_current' };
  }
  const evidence = { ...base, generation: record.generation, recordDigest: record.recordDigest };
  const observed = rowOfType(rows, 'gateway.configuration_observed');
  const observation = currentObservation(observed, requested, record);
  if (!observation) {
    return pending(evidence, 'observation', requested.time, now);
  }
  if (!exactReceipt(policy, member, observation)) {
    return pending(evidence, 'receipt', requested.time, now);
  }
  // Share the bridge's availability rule; matching receipts alone cannot enable tools.
  if (!isToolPolicyAvailable(policy, now.getTime())) {
    return { ...evidence, status: 'disabled' };
  }
  return { ...evidence, status: 'ready', configDigest: observation.configDigest,
    observedAt: observation.observedAt };
}

/** Reject a Gateway observation that predates the request or describes another generation. */
function currentObservation(observed: Row | undefined, requested: Row, record: Configuration) {
  if (!observed) return null;
  const observation = gatewayObservationSchema.parse(observed.data);
  if (observation.generation !== record.generation ||
      observation.recordDigest !== record.recordDigest ||
      Number(observed.position) <= Number(requested.position)) {
    return null;
  }
  return observation;
}

/** Verify the saved configuration and tool details against the current review. */
function currentMember(policy: ToolPolicy, record: Configuration, member: Member) {
  const { recordDigest, ...saved } = record;
  const digest = losslessJson(JSON.stringify(saved)).digest;
  const fragmentDigest = losslessJson(JSON.stringify(member.entry)).digest;
  return recordDigest === digest && member.fragmentDigest === fragmentDigest &&
    member.fragmentDigest === policy.publication?.fragmentDigest &&
    member.entry.reviewRevision === policy.reviewRevision &&
    isToolReviewCurrent(policy);
}

/** Require the receipt for this server to match the observed Gateway process and review. */
function exactReceipt(policy: ToolPolicy, member: Member, observation: Observation) {
  const receipt = policy.configurationObservation;
  return receipt !== undefined && receipt.serverId === policy.serverId &&
    receipt.changeRef === member.changeRef && receipt.fragmentDigest === member.fragmentDigest &&
    receipt.sourceSequence === member.sourceSequence &&
    receipt.reviewRevision === member.entry.reviewRevision &&
    receipt.generation === observation.generation && receipt.recordDigest === observation.recordDigest &&
    receipt.configDigest === observation.configDigest && receipt.processRef === observation.processRef &&
    receipt.observedAt === observation.observedAt;
}

/** Distinguish an update still in progress from one whose delivery window has elapsed. */
function pending(evidence: { generation: number }, stage: string, requestedAt: string, now: Date) {
  // Report uncertainty after the delivery window, without claiming that delivery failed.
  if (now.getTime() - Date.parse(requestedAt) >= 30_000) {
    return { ...evidence, status: 'unknown', stage, reason: 'deadline' };
  }
  return { ...evidence, status: 'applying', stage, reason: 'not_observed' };
}
