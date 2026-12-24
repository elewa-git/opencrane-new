/** @file Read member access and follow role changes and removals by command ID. */

import type { z } from 'zod';
import {
  memberDetailSchema, memberHeaderSchema, memberRoleCommandSchema, memberRoleReceiptSchema,
  memberRoleStatusSchema, memberRemovalReceiptSchema, memberChangeConflictSchema,
} from '@opencrane/protocol-people-members';
import type { MemberRemovalCommand } from '@opencrane/protocol-people-removal/types';
import { memberAccessSchema, memberDepartureSchema } from '@opencrane/protocol-people-inventory';
import { fetchMemberRead } from './search/member-search-api';
import {
  MemberResult, type Access, type Departure, type Detail, type Header, type ReadResult,
  type RemovalResult, type RoleCommand, type RoleReceipt, type RoleResult, type RoleStatus,
} from './members.types';

const noConflictDetails = '';

// A restricted header must never trigger a separate access read.
const memberReply = memberDetailSchema.or(memberHeaderSchema);

/** Recognise an access denial before attempting to read the response body. */
async function read<T>(
  url: string, signal: AbortSignal, schema: z.ZodType<T>, joinMayBeApplying = false,
): Promise<ReadResult<T>>
{
  /** Keep retries on the original member address. */
  function readUrl()
  {
    return url;
  }
  try
  {
    let response: Response;
    if (joinMayBeApplying)
    {
      response = await fetchMemberRead(readUrl, signal);
    }
    else
    {
      response = await fetch(url, { headers: { accept: 'application/json' }, signal });
    }
    // Check the status before reading a denied body, which may contain no JSON.
    if (response.status === 401 || response.status === 403)
    {
      return { kind: MemberResult.Denied, status: response.status };
    }
    if (response.status === 404)
      return { kind: MemberResult.Missing };
    if (!response.ok)
      return { kind: MemberResult.Failed };
    return checkedReply(response, schema);
  }
  catch
  {
    return { kind: MemberResult.Failed };
  }
}

/** Accept the permitted full details or a header with restricted permissions. */
export async function fetchMember(
  memberId: string, signal: AbortSignal,
): Promise<ReadResult<Header | Detail>>
{
  const url = `/api/members/${encodeURIComponent(memberId)}`;
  return read(url, signal, memberReply, true);
}

/** Check the separate list of permissions for the selected member. */
export async function fetchMemberAccess(
  memberId: string, signal: AbortSignal,
): Promise<ReadResult<Access>>
{
  const url = `/api/members/${encodeURIComponent(memberId)}/access`;
  return read(url, signal, memberAccessSchema);
}

/** Check the consequences of removal before the person reviews them. */
export async function fetchDeparture(
  memberId: string, signal: AbortSignal,
): Promise<ReadResult<Departure>>
{
  const url = `/api/members/${encodeURIComponent(memberId)}/departure`;
  return read(url, signal, memberDepartureSchema);
}

/** A successful HTTP status alone never confirms a member read or command. */
async function checkedReply<T>(response: Response, schema: z.ZodType<T>): Promise<ReadResult<T>>
{
  try
  {
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success)
      return { kind: MemberResult.Failed };
    return { kind: MemberResult.Ok, value: parsed.data };
  }
  catch
  {
    return { kind: MemberResult.Failed };
  }
}

/** Let the caller distinguish a lost body from a conflict with no readable reason. */
async function conflictReason(response: Response): Promise<string>
{
  const parsed = memberChangeConflictSchema.safeParse(await response.json());
  if (!parsed.success)
    return noConflictDetails;
  return parsed.data.reason ?? noConflictDetails;
}

/** Distinguish the recorded removal from a conflict or an uncertain result. */
async function removalReply(response: Response): Promise<RemovalResult>
{
  if (response.status === 401 || response.status === 403)
  {
    return { kind: MemberResult.Denied, status: response.status };
  }
  if (response.status === 404)
    return { kind: MemberResult.Missing };
  if (response.status === 409)
  {
    return { kind: MemberResult.Conflict, reason: await conflictReason(response) };
  }
  if (!response.ok)
    return { kind: MemberResult.Failed };
  return checkedReply(response, memberRemovalReceiptSchema);
}

/** Submit the command for the version of the departure review shown to the user. */
export async function sendMemberRemoval(memberId: string, body: MemberRemovalCommand,
  signal: AbortSignal): Promise<RemovalResult>
{
  try
  {
    const response = await fetch(`/api/members/${encodeURIComponent(memberId)}/remove`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal,
    });
    return await removalReply(response);
  }
  catch
  {
    return { kind: MemberResult.Failed };
  }
}

/** Check the recorded removal without sending a second command. */
export async function fetchRemovalStatus(memberId: string, commandId: string,
  signal: AbortSignal): Promise<RemovalResult>
{
  try
  {
    const path = `/api/members/${encodeURIComponent(memberId)}/changes/`;
    const response = await fetch(path + encodeURIComponent(commandId), { signal });
    return await removalReply(response);
  }
  catch
  {
    return { kind: MemberResult.Failed };
  }
}

/** Check a role receipt or status while preserving any reason for a conflict. */
async function roleReply<T>(response: Response,
  schema: z.ZodType<T>,
): Promise<RoleResult<T>>
{
  if (response.status === 401 || response.status === 403)
  {
    return { kind: MemberResult.Denied, status: response.status };
  }
  if (response.status === 404)
    return { kind: MemberResult.Missing };
  if (response.status === 400)
    return { kind: MemberResult.Invalid };
  if (response.status === 409)
  {
    try
    {
      return { kind: MemberResult.Conflict, reason: await conflictReason(response) };
    }
    catch
    {
      return { kind: MemberResult.Conflict, reason: noConflictDetails };
    }
  }
  if (!response.ok)
    return { kind: MemberResult.Failed };
  return checkedReply(response, schema);
}

/** Validate the selected role and member version before submission. */
export async function sendMemberRole(memberId: string, body: RoleCommand,
  signal: AbortSignal): Promise<RoleResult<RoleReceipt>>
{
  const command = memberRoleCommandSchema.safeParse(body);
  if (!command.success)
    return { kind: MemberResult.Invalid };
  try
  {
    const response = await fetch(`/api/members/${encodeURIComponent(memberId)}/role`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command.data), signal,
    });
    return await roleReply(response, memberRoleReceiptSchema);
  }
  catch
  {
    return { kind: MemberResult.Failed };
  }
}

/** Read the outcome of the original role change without sending it again. */
export async function fetchMemberRoleStatus(memberId: string, commandId: string,
  signal: AbortSignal): Promise<RoleResult<RoleStatus>>
{
  try
  {
    const path = `/api/members/${encodeURIComponent(memberId)}/changes/`;
    const response = await fetch(path + encodeURIComponent(commandId), { signal });
    return await roleReply(response, memberRoleStatusSchema);
  }
  catch
  {
    return { kind: MemberResult.Failed };
  }
}
