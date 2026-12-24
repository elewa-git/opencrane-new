/** @file Read current group membership and compare work answers before saving. */
import { chatGroupsSchema, type WorkAnswers } from '@opencrane/protocol';

/** Keep the group identity and display name for the work step. */
export type GroupRow = {
  /** Send this id with the work answer. */
  groupId: string;
  /** Show this group name on the form. */
  name: string
};
/** Keep only the group ID in the work answer. */
export function groupIdFromRow(row: GroupRow): string {
  return row.groupId;
}
/** Distinguish a checked group list from a refusal or a temporary failure. */
export type GroupsResult =
  | {
    /** The member may review these groups. */
    kind: 'ready';
    /** List the groups on this page. */
    rows: GroupRow[];
    /** Indicate that another page exists. */
    hasMore: boolean
  }
  | {
    /** Clear private drafts when access ends. */
    kind: 'refused';
    /** Distinguish an expired session from refused access. */
    status: 401 | 403
  }
  | {
    /** Allow a retry without changing the work draft. */
    kind: 'failed'
  };

/** Read up to sixteen groups and distinguish lost access from a failed lookup. */
export async function readCurrentGroups(request: AbortController): Promise<GroupsResult> {
  try {
    const response = await fetch('/api/chat/groups?limit=16', {
      cache: 'no-store', signal: request.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { kind: 'refused', status: response.status };
    }
    if (!response.ok) return { kind: 'failed' };
    const parsed = chatGroupsSchema.parse(await response.json());
    if (parsed.rows.length > 16) return { kind: 'failed' };
    return { kind: 'ready', rows: parsed.rows, hasMore: parsed.next !== null };
  } catch {
    return { kind: 'failed' };
  }
}

/** Accept text that fits the byte limit and survives a UTF-8 round trip. */
export function checkedWorkDescription(value: string): string | null {
  const trimmed = value.trim();
  const encoded = new TextEncoder().encode(trimmed);
  const decoded = new TextDecoder('utf-8', { ignoreBOM: true }).decode(encoded);
  if (encoded.byteLength < 1 || encoded.byteLength > 4096 || decoded !== trimmed) return null;
  for (const character of trimmed) {
    const code = character.charCodeAt(0);
    if (code < 32 && code !== 9 && code !== 10) return null;
  }
  return trimmed;
}

/** Skip a save only when both the description and group membership match. */
export function sameWorkAnswers(saved: WorkAnswers, current: WorkAnswers): boolean {
  if (saved.workDescription !== current.workDescription) return false;
  return sameGroupIds(saved.groupIds, current.groupIds);
}

/** Compare group IDs without treating a different display order as a change. */
export function sameGroupIds(savedIds: string[], currentIds: string[]): boolean {
  if (savedIds.length !== currentIds.length) return false;
  const oldIds = new Set(savedIds);
  for (const groupId of currentIds) {
    if (!oldIds.has(groupId)) return false;
  }
  return true;
}
