/** @file Keep add-on requests and replies available for the requester and the review queue. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  AddonEventType,
  addonDecidedDataSchema,
  addonRequestedDataSchema,
} from '@opencrane/events-tools-requests';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';
import { addonRequestsSchema } from '@opencrane/protocol-tools-addons';
import type { AddonRequestRow } from '@opencrane/protocol-tools-addons/types';

/** Resume the request list at its last saved position when the catalogue worker restarts. */
const requestCheckpoint = 'addon-requests';

type SavedRequest = Pick<AddonRequestRow, 'requestedAt' | 'requesterName' | 'decision'> & {
  details: ReturnType<typeof addonRequestedDataSchema.parse>;
};

/** Keep one row for each request in its own installation. */
async function create(db: Query)
{
  await db.query(`CREATE TABLE IF NOT EXISTS addon_requests (
    silo TEXT NOT NULL, request_id TEXT NOT NULL, member_id TEXT NOT NULL,
    requested_at TEXT NOT NULL, details JSONB NOT NULL, decision JSONB,
    PRIMARY KEY (silo, request_id))`);
}

/** Remove the list before the worker replays the saved requests and decisions. */
async function drop(db: Query)
{
  await db.query('DROP TABLE IF EXISTS addon_requests');
}

/** Save a request once and omit the administrator’s ID from the displayed answer. */
async function apply(db: Query, event: EventEnvelope)
{
  if (event.type === AddonEventType.Requested)
  {
    const data = addonRequestedDataSchema.parse(event.data);
    await db.query(`INSERT INTO addon_requests VALUES ($1,$2,$3,$4,$5,NULL)
      ON CONFLICT DO NOTHING`, [event.silo, data.requestId, data.requestedBy,
      event.time, JSON.stringify(data)]);
  }
  else if (event.type === AddonEventType.Decided)
  {
    const { requestId, decidedBy: _decidedBy, ...decision } =
      addonDecidedDataSchema.parse(event.data);
    await db.query(`UPDATE addon_requests SET decision = $3
      WHERE silo = $1 AND request_id = $2`, [event.silo, requestId, JSON.stringify(decision)]);
  }
}

/** Track progress separately from the tool catalogue in the same worker. */
export const addonRequests: Projection = { name: requestCheckpoint, create, drop, apply };

/**
 * Supply a member ID for a private list. Check access after loading the rows.
 * Require administrator access before returning the full queue.
 */
export async function readAddonRequests(
  db: Query, silo: string, memberId?: string,
): Promise<AddonRequestRow[]>
{
  const result = await db.query<SavedRequest>(`SELECT requests.details,
    requests.requested_at AS "requestedAt", requests.decision,
    COALESCE(members.display_name, 'Former member') AS "requesterName"
    FROM addon_requests requests LEFT JOIN members
      ON members.silo = requests.silo AND members.member_id = requests.member_id
    WHERE requests.silo = $1 AND ($2::text IS NULL OR requests.member_id = $2)
    ORDER BY requests.requested_at DESC, requests.request_id`, [silo, memberId ?? null]);
  const rows: AddonRequestRow[] = [];
  for (const row of result.rows)
  {
    const details = addonRequestedDataSchema.parse(row.details);
    const request = {
      ...details,
      requestedAt: row.requestedAt,
      requesterName: row.requesterName,
      decision: row.decision,
    };
    rows.push(request);
  }
  const resultPage = { rows, tools: [] };
  return addonRequestsSchema.parse(resultPage).rows;
}
