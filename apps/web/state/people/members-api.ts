import { memberAccessSchema, memberDepartureSchema, memberDetailSchema,
  memberHeaderSchema, memberRoleCommandSchema, memberRoleReceiptSchema,
  memberRoleStatusSchema, memberRemovalReceiptSchema, memberChangeConflictSchema,
  type MemberRemovalCommand, type MemberRemovalReceipt } from '@opencrane/protocol';
import type { z } from 'zod';
import { fetchMemberRead } from './member-search-api';

export type Header = ReturnType<typeof memberHeaderSchema.parse>;
export type Detail = ReturnType<typeof memberDetailSchema.parse>;
export type Access = ReturnType<typeof memberAccessSchema.parse>;
export type Departure = ReturnType<typeof memberDepartureSchema.parse>;
export type RoleReceipt = ReturnType<typeof memberRoleReceiptSchema.parse>;
export type RoleStatus = ReturnType<typeof memberRoleStatusSchema.parse>;
export type ReadResult<T> = { kind: 'ok'; value: T } | { kind: 'denied'; status: number }
  | { kind: 'missing' | 'failed' };
export type RoleResult<T> = ReadResult<T> | { kind: 'invalid' }
  | { kind: 'conflict'; reason: string };

/** Recognise an access denial before attempting to read the response body. */
async function read(url: string, signal: AbortSignal,
  joinMayBeApplying = false): Promise<ReadResult<unknown>> {
  /** Keep retries on the original member address. */
  function readUrl() {
    return url;
  }
  try {
    let response: Response;
    if (joinMayBeApplying) {
      response = await fetchMemberRead(readUrl, signal);
    } else {
      response = await fetch(url, { headers: { accept: 'application/json' }, signal });
    }
    // Check the status before reading a denied body, which may contain no JSON.
    if (response.status === 401 || response.status === 403) {
      return { kind: 'denied', status: response.status };
    }
    if (response.status === 404) return { kind: 'missing' };
    if (!response.ok) return { kind: 'failed' };
    return { kind: 'ok', value: await response.json() as unknown };
  } catch {
    return { kind: 'failed' };
  }
}

/** Accept the permitted full details or a header with restricted permissions. */
export async function fetchMember(
  memberId: string, signal: AbortSignal,
): Promise<ReadResult<Header | Detail>> {
  const result = await read(`/api/members/${encodeURIComponent(memberId)}`, signal, true);
  if (result.kind !== 'ok') return result;
  const full = memberDetailSchema.safeParse(result.value);
  if (full.success) return { kind: 'ok', value: full.data };
  const header = memberHeaderSchema.safeParse(result.value);
  if (header.success) return { kind: 'ok', value: header.data };
  return { kind: 'failed' };
}

/** Check the separate list of permissions for the selected member. */
export async function fetchMemberAccess(
  memberId: string, signal: AbortSignal,
): Promise<ReadResult<Access>> {
  const result = await read(`/api/members/${encodeURIComponent(memberId)}/access`, signal);
  if (result.kind !== 'ok') return result;
  const parsed = memberAccessSchema.safeParse(result.value);
  if (!parsed.success) return { kind: 'failed' };
  return { kind: 'ok', value: parsed.data };
}

/** Check the consequences of removal before the person reviews them. */
export async function fetchDeparture(
  memberId: string, signal: AbortSignal,
): Promise<ReadResult<Departure>> {
  const result = await read(`/api/members/${encodeURIComponent(memberId)}/departure`, signal);
  if (result.kind !== 'ok') return result;
  const parsed = memberDepartureSchema.safeParse(result.value);
  if (!parsed.success) return { kind: 'failed' };
  return { kind: 'ok', value: parsed.data };
}

export type RemovalResult = ReadResult<MemberRemovalReceipt> | { kind: 'conflict'; reason: string };

/** Distinguish the recorded removal from a conflict or an uncertain result. */
async function removalReply(response: Response): Promise<RemovalResult> {
  if (response.status === 401 || response.status === 403) {
    return { kind: 'denied', status: response.status };
  }
  if (response.status === 404) return { kind: 'missing' };
  if (response.status === 409) {
    const raw: unknown = await response.json();
    const parsed = memberChangeConflictSchema.safeParse(raw);
    return { kind: 'conflict', reason: parsed.success ? parsed.data.reason ?? '' : '' };
  }
  if (!response.ok) return { kind: 'failed' };
  const raw: unknown = await response.json();
  const parsed = memberRemovalReceiptSchema.safeParse(raw);
  if (!parsed.success) return { kind: 'failed' };
  return { kind: 'ok', value: parsed.data };
}

/** Submit the command for the version of the departure review shown to the user. */
export async function sendMemberRemoval(memberId: string, body: MemberRemovalCommand,
  signal: AbortSignal): Promise<RemovalResult> {
  try {
    const response = await fetch(`/api/members/${encodeURIComponent(memberId)}/remove`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal,
    });
    return await removalReply(response);
  } catch { return { kind: 'failed' }; }
}

/** Check the recorded removal without sending a second command. */
export async function fetchRemovalStatus(memberId: string, commandId: string,
  signal: AbortSignal): Promise<RemovalResult> {
  try {
    const path = `/api/members/${encodeURIComponent(memberId)}/changes/`;
    const response = await fetch(path + encodeURIComponent(commandId), { signal });
    return await removalReply(response);
  } catch { return { kind: 'failed' }; }
}

/** Check a role receipt or status while preserving any reason for a conflict. */
async function roleReply<T>(response: Response,
  schema: z.ZodType<T>,
): Promise<RoleResult<T>> {
  if (response.status === 401 || response.status === 403) {
    return { kind: 'denied', status: response.status };
  }
  if (response.status === 404) return { kind: 'missing' };
  if (response.status === 400) return { kind: 'invalid' };
  if (response.status === 409) {
    try {
      const raw: unknown = await response.json();
      const parsed = memberChangeConflictSchema.safeParse(raw);
      return { kind: 'conflict', reason: parsed.success ? parsed.data.reason ?? '' : '' };
    } catch { return { kind: 'conflict', reason: '' }; }
  }
  if (!response.ok) return { kind: 'failed' };
  try {
    const raw: unknown = await response.json();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return { kind: 'failed' };
    return { kind: 'ok', value: parsed.data };
  } catch { return { kind: 'failed' }; }
}

/** Validate the selected role and member version before submission. */
export async function sendMemberRole(memberId: string, body: unknown,
  signal: AbortSignal): Promise<RoleResult<RoleReceipt>> {
  const command = memberRoleCommandSchema.safeParse(body);
  if (!command.success) return { kind: 'invalid' };
  try {
    const response = await fetch(`/api/members/${encodeURIComponent(memberId)}/role`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command.data), signal,
    });
    return await roleReply(response, memberRoleReceiptSchema);
  } catch { return { kind: 'failed' }; }
}

/** Read the outcome of the original role change without sending it again. */
export async function fetchMemberRoleStatus(memberId: string, commandId: string,
  signal: AbortSignal): Promise<RoleResult<RoleStatus>> {
  try {
    const path = `/api/members/${encodeURIComponent(memberId)}/changes/`;
    const response = await fetch(path + encodeURIComponent(commandId), { signal });
    return await roleReply(response, memberRoleStatusSchema);
  } catch { return { kind: 'failed' }; }
}
