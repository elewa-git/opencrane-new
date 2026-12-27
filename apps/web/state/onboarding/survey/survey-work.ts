/** @file Read current group membership and compare work answers before saving. */
import { chatGroupsSchema } from '@opencrane/protocol-chat-participants';
import type { WorkAnswers } from '@opencrane/protocol-agents-survey/types';
import { maximumAnswerBytes } from '../onboarding.types';
import { GroupStatus, type GroupRow, type GroupsResult } from './survey.types';

const groupPageSize = 16;
const groupPage = '/api/chat/groups?limit=' + groupPageSize;

/** Keep only the group ID in the work answer. */
export function groupIdFromRow(row: GroupRow): string
{
  return row.groupId;
}

/** Read up to sixteen groups and distinguish lost access from a failed lookup. */
export async function readCurrentGroups(request: AbortController): Promise<GroupsResult>
{
  try {
    const response = await fetch(groupPage, {
      cache: 'no-store', signal: request.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { kind: GroupStatus.Refused, status: response.status };
    }
    if (!response.ok)
      return { kind: GroupStatus.Failed };
    const parsed = chatGroupsSchema.parse(await response.json());
    if (parsed.rows.length > groupPageSize)
      return { kind: GroupStatus.Failed };
    return { kind: GroupStatus.Ready, rows: parsed.rows, hasMore: parsed.next !== null };
  } catch {
    return { kind: GroupStatus.Failed };
  }
}

/** Accept text that fits the byte limit and survives a UTF-8 round trip. */
export function checkedWorkDescription(value: string): string | null
{
  const trimmed = value.trim();
  const encoded = new TextEncoder().encode(trimmed);
  const decoded = new TextDecoder('utf-8', { ignoreBOM: true }).decode(encoded);
  if (encoded.byteLength < 1 || encoded.byteLength > maximumAnswerBytes || decoded !== trimmed)
    return null;
  for (const character of trimmed) {
    const code = character.charCodeAt(0);
    if (code < 32 && code !== 9 && code !== 10)
      return null;
  }
  return trimmed;
}

/** Skip a save only when both the description and group membership match. */
export function sameWorkAnswers(saved: WorkAnswers, current: WorkAnswers): boolean
{
  if (saved.workDescription !== current.workDescription)
    return false;
  return sameGroupIds(saved.groupIds, current.groupIds);
}

/** Compare group IDs without treating a different display order as a change. */
export function sameGroupIds(savedIds: string[], currentIds: string[]): boolean
{
  if (savedIds.length !== currentIds.length)
    return false;
  const oldIds = new Set(savedIds);
  for (const groupId of currentIds) {
    if (!oldIds.has(groupId))
      return false;
  }
  return true;
}
