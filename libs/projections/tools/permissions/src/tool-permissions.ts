/** @file Rebuild the list of personal tool choices that members see in their settings. */
import {
  personalToolChoiceDataSchema, ToolPermissionEventType,
} from '@opencrane/events-tools-permissions';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { PersonalToolPermission } from '@opencrane/protocol-tools-permissions/types';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';

/** Keep one current choice per member and tool in each silo. */
async function create(db: Query) {
  await db.query(`CREATE TABLE IF NOT EXISTS personal_tool_permissions (
    silo TEXT NOT NULL, member_id TEXT NOT NULL, server_id TEXT NOT NULL,
    tool_name TEXT NOT NULL, mode TEXT NOT NULL, position BIGINT NOT NULL,
    decided_at TEXT NOT NULL, PRIMARY KEY (silo, member_id, server_id, tool_name))`);
}

/** Discard the read table before replaying the permission log. */
async function drop(db: Query) {
  await db.query('DROP TABLE IF EXISTS personal_tool_permissions');
}

/** Replace the displayed choice when a member saves a new mode. */
async function apply(db: Query, event: EventEnvelope, position: number) {
  if (event.type !== ToolPermissionEventType.ModeSet) {
    return;
  }
  const choice = personalToolChoiceDataSchema.parse(event.data);
  await db.query(`INSERT INTO personal_tool_permissions VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (silo, member_id, server_id, tool_name)
    DO UPDATE SET mode = $5, position = $6, decided_at = $7`,
  [event.silo, choice.memberId, choice.serverId, choice.toolName, choice.mode,
    position, event.time]);
}

/** Register the handlers that replay personal tool settings. */
export const personalToolPermissions: Projection = {
  name: 'personal-tool-permissions', create, drop, apply,
};

/** List one member’s saved choices for the selected tool server. */
export async function readPersonalToolPermissions(db: Query, silo: string,
  memberId: string, serverId: string): Promise<PersonalToolPermission[]> {
  const result = await db.query<PersonalToolPermission>(`SELECT tool_name AS "toolName", mode,
    position AS sequence FROM personal_tool_permissions
    WHERE silo = $1 AND member_id = $2 AND server_id = $3`, [silo, memberId, serverId]);
  const choices: PersonalToolPermission[] = [];
  for (const row of result.rows) {
    const choice = { ...row, sequence: Number(row.sequence) };
    choices.push(choice);
  }
  return choices;
}
