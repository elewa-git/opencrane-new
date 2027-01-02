/**
 * @file Keep the latest known state of each assistant’s Computer in a table.
 *
 * The server reads it for the Computer list and for chats. A rebuild fills a second table with the
 * same rules.
 */
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { ComputerRow } from '@opencrane/protocol-computers-inventory/types';
import { lifecycleComputerState } from './computer-chat-state.ts';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';

/** List the events that can change a row in this table. */
const eventTypes = new Set([
  'assistant.created', 'computer.claimed', 'computer.ready', 'computer.suspended',
  'computer.resumed', 'computer.lost', 'computer.retired',
]);
/** Name the table that a rebuild fills while the live table stays in use. */
export const replayComputersTable = 'computers_replay';

/** Read required text from an event and stop replay if it is missing. */
function field(data: unknown, name: string): string {
  if (typeof data !== 'object' || data === null) throw new Error('Invalid computer event data');
  const value: unknown = Reflect.get(data, name);
  if (typeof value !== 'string') throw new Error(`Missing computer ${name}`);
  return value;
}
/** Read a required whole number from an event and stop replay if it is missing. */
function numberField(data: unknown, name: string): number {
  if (typeof data !== 'object' || data === null) throw new Error('Invalid computer event data');
  const value: unknown = Reflect.get(data, name);
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error(`Missing computer ${name}`);
  return value;
}

/** Combine the saved chat state with this event, so the worker need not reread older events. */
async function nextChatState(db: Query, table: string, event: EventEnvelope) {
  const previous = await db.query<{
    chat_state: 'ready' | 'starting' | 'recovering'; recovered: boolean; lost_at: string | null;
  }>(`SELECT chat_state, recovered, lost_at FROM ${table}
    WHERE silo = $1 AND assistant_id = $2`, [event.silo, field(event.data, 'assistantId')]);
  const row = previous.rows[0];
  let previousState;
  if (row) {
    previousState = { computerState: row.chat_state,
      computerRecovered: row.recovered, computerLostAt: row.lost_at ?? undefined };
  }
  const lifecycleRows = [{ event }];
  return lifecycleComputerState(lifecycleRows, previousState);
}

/** Use the same rules for the live table and the one filled during a rebuild. */
function computerProjection(name: string, table: string): Projection {
  return {
    name,
    /** Create the table and add the chat columns that older installations lack. */
    async create(db) {
      await db.query(`CREATE TABLE IF NOT EXISTS ${table} (
        silo TEXT NOT NULL, assistant_id TEXT NOT NULL, owner_id TEXT NOT NULL,
        kind TEXT NOT NULL, computer_id TEXT, sandbox_uid TEXT, generation INTEGER NOT NULL DEFAULT 0,
        token_id TEXT, status TEXT NOT NULL, changed_at TEXT NOT NULL, position BIGINT NOT NULL,
        chat_state TEXT NOT NULL DEFAULT 'starting', recovered BOOLEAN NOT NULL DEFAULT FALSE,
        lost_at TEXT, PRIMARY KEY (silo, assistant_id))`);
      await db.query(`ALTER TABLE ${table}
        ADD COLUMN IF NOT EXISTS chat_state TEXT NOT NULL DEFAULT 'starting',
        ADD COLUMN IF NOT EXISTS recovered BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS lost_at TEXT`);
    },
    /** Remove the table so that a rebuild can start again. */
    drop: (db) => db.query(`DROP TABLE IF EXISTS ${table}`).then(() => undefined),
    /** Save one Computer change. Throw when no assistant was created for that Computer. */
    async apply(db, event, position) {
      if (!eventTypes.has(event.type)) return;
      const data: unknown = getEventDefinition(event.type)?.dataSchema.parse(event.data);
      const assistantId = field(data, 'assistantId');
      if (event.type === 'assistant.created') {
        if (event.subject !== `assistant-${assistantId}`) throw new Error('Assistant subject mismatch');
        await db.query(`INSERT INTO ${table}
          (silo, assistant_id, owner_id, kind, status, changed_at, position)
          VALUES ($1, $2, $3, $4, 'claiming', $5, $6)
          ON CONFLICT (silo, assistant_id) DO NOTHING`,
        [event.silo, assistantId, field(data, 'ownerId'), field(data, 'kind'), event.time, position]);
        return;
      }
      if (event.subject !== `computer-${assistantId}`) throw new Error('Computer subject mismatch');
      const status = ({ 'computer.claimed': 'claiming', 'computer.ready': 'ready',
        'computer.suspended': 'suspended', 'computer.resumed': 'starting',
        'computer.lost': 'lost', 'computer.retired': 'retired' } as Record<string, string>)[event.type];
      const claimed = event.type === 'computer.claimed';
      const resumed = event.type === 'computer.resumed';
      const state = await nextChatState(db, table, event);
      const result = await db.query(`UPDATE ${table} SET computer_id = COALESCE($3, computer_id),
        sandbox_uid = COALESCE($4, sandbox_uid), generation = COALESCE($5, generation),
        token_id = COALESCE($6, token_id), status = $7, changed_at = $8, position = $9,
        chat_state = $10, recovered = $11, lost_at = $12
        WHERE silo = $1 AND assistant_id = $2 RETURNING assistant_id`, [event.silo, assistantId,
        claimed ? field(data, 'computerId') : null, typeof data === 'object' && data !== null && 'sandboxUid' in data ? field(data, 'sandboxUid') : null,
        claimed ? numberField(data, 'generation') : null,
        claimed || resumed ? field(data, 'tokenId') : null, status, event.time, position,
        state.computerState, state.computerRecovered, state.computerLostAt ?? null]);
      if (!result.rows.length) throw new Error('Computer event requires an assistant');
    },
  };
}

/** Keep the table that the server reads. */
export const computers = computerProjection('computers', 'computers');
/** Fill a separate table during a rebuild. */
export const replayComputers = computerProjection('computers-replay', replayComputersTable);

/** Describe one Computer as it comes back from the table. */
export interface ComputerDbRow extends Record<string, unknown> {
  /** Identify the assistant that uses this Computer. */
  assistant_id: string;
  /** Name the member or team that owns the assistant. */
  owner_id: string;
  /** Say whether the owner is a member or a team. */
  kind: 'personal' | 'team';
  /** Identify the claimed Computer, or null before the first claim. */
  computer_id: string | null;
  /** Count the Computers that this assistant has claimed. */
  generation: number;
  /** Give the state after the latest recorded change. */
  status: ComputerRow['status'];
  /** Show when that change was recorded. */
  changed_at: string;
}

/** Give rows the field names that the Computer list uses in the browser. */
export function mapComputerRows(rows: ComputerDbRow[]): ComputerRow[] {
  return rows.map((row) => ({ assistantId: row.assistant_id, ownerId: row.owner_id,
    kind: row.kind, computerId: row.computer_id, generation: row.generation,
    status: row.status, changedAt: row.changed_at }));
}
