/** @file Read groups and confirm changes against both membership and access. */

import {
  addMemberCommandSchema, createGroupCommandSchema, groupChangeSchema, groupReceiptSchema,
  groupsResponseSchema,
  removeMemberCommandSchema,
} from '@opencrane/protocol-people-groups';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { waitForRead } from '../../../connection/reads/read-retry';
import { bothProjectionsCurrent } from '../../../projections';
import {
  GroupMethod, GroupReply, type AddMember, type ChangeCheck, type CreateGroup, type FailureKind,
  type GroupChange, type MembershipChange, type Outcome, type Receipt, type RemoveMember,
} from './groups.types';

/** Distinguish losing access to a read from refusal of one particular change. */
export function classifyStatus(status: number, method: GroupMethod): FailureKind
{
  // A refused read clears protected data; a refused command can have a group-level cause.
  if (status === 401 || (status === 403 && method === GroupMethod.Read))
    return GroupReply.AccessChanged;
  if (status === 403)
    return GroupReply.Refused;
  if (status === 400)
    return GroupReply.Invalid;
  if (status === 409)
    return GroupReply.Conflict;
  if (status === 404)
    return GroupReply.NotFound;
  return GroupReply.Unavailable;
}

/** Read the groups the current account may see in the directory. */
export async function fetchGroups(signal: AbortSignal): Promise<Outcome<GroupRow[]>>
{
  return readRows('/api/groups', signal, false);
}

/** Look up the selected group without sending the whole list to the screen. */
export async function fetchGroup(
  groupId: string, signal: AbortSignal,
): Promise<Outcome<GroupRow | undefined>>
{
  return readRows(`/api/groups/${encodeURIComponent(groupId)}`, signal, true);
}

function readRows(url: string, signal: AbortSignal, single: false): Promise<Outcome<GroupRow[]>>;
function readRows(
  url: string, signal: AbortSignal, single: true,
): Promise<Outcome<GroupRow | undefined>>;
/** Check the returned rows and reject multiple groups for a single group request. */
async function readRows(
  url: string, signal: AbortSignal, single: boolean,
): Promise<Outcome<GroupRow[] | GroupRow | undefined>>
{
  try
  {
    const response = await fetch(url, { headers: { accept: 'application/json' }, signal });
    if (!response.ok)
    {
      return { kind: classifyStatus(response.status, GroupMethod.Read), status: response.status };
    }
    const result = groupsResponseSchema.safeParse(await response.json());
    if (!result.success || (single && result.data.rows.length > 1))
    {
      return { kind: GroupReply.Unavailable };
    }
    if (single)
      return { kind: GroupReply.Ok, value: result.data.rows[0] };
    return { kind: GroupReply.Ok, value: result.data.rows };
  }
  catch
  {
    return { kind: GroupReply.Unavailable };
  }
}

/** Check the proposed group and command identifiers before creating a group. */
export async function sendCreateGroup(
  body: CreateGroup, signal: AbortSignal,
): Promise<Outcome<Receipt>>
{
  const command = createGroupCommandSchema.safeParse(body);
  if (!command.success)
    return { kind: GroupReply.Invalid };
  return sendPost('/api/groups', command.data, signal);
}

/** Check the removal request before sending it to the selected group. */
export async function sendRemoveMember(
  groupId: string, body: RemoveMember, signal: AbortSignal,
): Promise<Outcome<Receipt>>
{
  const command = removeMemberCommandSchema.safeParse(body);
  if (!command.success)
    return { kind: GroupReply.Invalid };
  const url = `/api/groups/${encodeURIComponent(groupId)}`;
  return sendPost(url, command.data, signal);
}

/** Check the addition request before sending it to the selected group. */
export async function sendAddMember(
  groupId: string, body: AddMember, signal: AbortSignal,
): Promise<Outcome<Receipt>>
{
  const command = addMemberCommandSchema.safeParse(body);
  if (!command.success)
    return { kind: GroupReply.Invalid };
  const url = `/api/groups/${encodeURIComponent(groupId)}`;
  return sendPost(url, command.data, signal);
}

/** Keep a refused change distinct from an unconfirmed or malformed receipt. */
async function sendPost(
  url: string, body: CreateGroup | MembershipChange, signal: AbortSignal,
): Promise<Outcome<Receipt>>
{
  try
  {
    const response = await fetch(url, {
      method: GroupMethod.Change, headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal,
    });
    if (!response.ok)
    {
      return { kind: classifyStatus(response.status, GroupMethod.Change), status: response.status };
    }
    const result = groupReceiptSchema.safeParse(await response.json());
    if (!result.success)
      return { kind: GroupReply.Unavailable };
    return { kind: GroupReply.Ok, value: result.data };
  }
  catch
  {
    return { kind: GroupReply.Unavailable };
  }
}

/** Read the saved outcome for the original group and command identifiers. */
export async function fetchChange(
  groupId: string, commandId: string, signal: AbortSignal,
): Promise<Outcome<GroupChange>>
{
  try
  {
    const encodedGroupId = encodeURIComponent(groupId);
    const encodedCommandId = encodeURIComponent(commandId);
    const url = `/api/groups/${encodedGroupId}/changes/${encodedCommandId}`;
    const response = await fetch(url, { headers: { accept: 'application/json' }, signal });
    if (!response.ok)
    {
      return { kind: classifyStatus(response.status, GroupMethod.Read), status: response.status };
    }
    const result = groupChangeSchema.safeParse(await response.json());
    if (!result.success)
      return { kind: GroupReply.Unavailable };
    return { kind: GroupReply.Ok, value: result.data };
  }
  catch
  {
    return { kind: GroupReply.Unavailable };
  }
}

/** Wait for membership and access to catch up before confirming the change. */
export async function followChange(
  groupId: string, commandId: string, signal: AbortSignal,
): Promise<ChangeCheck>
{
  for (let attempt = 0; attempt < 20; attempt += 1)
  {
    if (signal.aborted)
      return { kind: GroupReply.Unavailable };
    const result = await fetchChange(groupId, commandId, signal);
    if (signal.aborted)
      return { kind: GroupReply.Unavailable };
    // Keep a missing receipt uncertain: a delayed command can still reach the server.
    if (result.kind !== GroupReply.Ok)
    {
      if (result.kind === GroupReply.AccessChanged)
      {
        if (result.status === undefined)
          return { kind: result.kind };
        return { kind: result.kind, status: result.status };
      }
      if (result.kind === GroupReply.NotFound)
      {
        return { kind: result.kind };
      }
      return { kind: GroupReply.Unavailable };
    }
    const change = result.value;
    if (bothProjectionsCurrent(change.projection))
    {
      return { kind: GroupReply.Current, checkedAt: new Date().toISOString() };
    }
    if (attempt < 19)
    {
      await waitForRead(500, signal);
    }
  }
  return { kind: GroupReply.Applying };
}
