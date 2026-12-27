/** @file Check each group change against current membership and saved group history. */

import { z } from 'zod';

import { TeamMembershipEvent, teamCreated } from '@opencrane/events-people-membership';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { history } from '@opencrane/event-store/event-history';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { GroupAction, groupReceiptSchema, groupRowSchema } from '@opencrane/protocol-people-groups';
import { groupCommandSchema } from '@opencrane/protocol-people-groups/commands';
import type { GroupCommand } from '@opencrane/protocol-people-groups/types';

import {
  activeMember, MemberAccessRefused as GroupRefused,
} from '../../effective-access/member-authority.ts';
import { RequiredMemberPermission } from '../../effective-access/member-authority.types.ts';

/** Refuse an edit that no longer matches the saved group or original command. */
export class GroupConflict extends Error
{
}

/** Match each command to the event used when saving or recovering its receipt. */
const groupEvents = {
  /** Start the group's history. */
  [GroupAction.Create]: teamCreated,
  /** Record the member joining the group. */
  [GroupAction.Add]: TeamMembershipEvent.Added,
  /** Record the member leaving the group. */
  [GroupAction.Remove]: TeamMembershipEvent.Removed,
} as const;

/** Look for the last membership change separately from group creation. */
const membershipEventPrefix = 'team.member_';
const text = z.string();
const recordedGroup = z.object({ teamId: text });
const recordedMember = z.object({ memberId: text });
const recordedSource = z.object({ membershipSource: text.optional() });
const sources = groupRowSchema.shape.membershipSource.enum;

/** Record the acting member alongside the group change. */
function eventData(input: GroupCommand, memberId: string)
{
  if (input.action === GroupAction.Create)
    return { teamId: input.groupId, name: input.name, createdBy: memberId };
  if (input.action === GroupAction.Add)
    return { teamId: input.groupId, memberId: input.memberId, addedBy: memberId };
  return { teamId: input.groupId, memberId: input.memberId, removedBy: memberId };
}

/** Match only the requested fields and leave extra saved metadata out of the comparison. */
function sameInput(row: StoredEvent, input: GroupCommand): boolean
{
  const teamId = z.literal(input.groupId);
  if (input.action === GroupAction.Create) {
    const creation = z.object({ teamId, name: z.literal(input.name) });
    return readEventFields(row.event, creation).success;
  }
  const change = z.object({ teamId, memberId: z.literal(input.memberId) });
  return readEventFields(row.event, change).success;
}

/** Reuse a saved result only when the request and actor match. */
function previous(rows: StoredEvent[], input: GroupCommand, memberId: string)
{
  /** Find the saved event with this command identifier. */
  function matchesCommand(row: StoredEvent)
  {
    return row.event.commandId === input.commandId;
  }
  const row = rows.find(matchesCommand);
  if (!row)
    return;
  const matches = sameInput(row, input);
  if (row.event.type !== groupEvents[input.action] || row.event.principal?.id !== memberId || !matches)
    throw new GroupConflict('Command id already used');
  return {
    status: groupReceiptSchema.shape.status.value,
    groupId: input.groupId,
    sequence: row.sequence,
    changeId: row.event.id,
  };
}

/** Verify the actor, then append once or return the saved result for the same command. */
export async function groupCommand(
  store: EventStore, binding: Binding, memberId: string, command: GroupCommand,
)
{
  const input = groupCommandSchema.parse(command);
  const subject = `team-${input.groupId}`;
  const subjects = [`member-${memberId}`];
  if (input.action !== GroupAction.Create)
    subjects.push(`member-${input.memberId}`);
  const fresh = await authorityFence(store, performance.now(), subjects);
  const administratorAuthority = { requiredRole: RequiredMemberPermission.Admin, fresh };
  await activeMember(store, binding, memberId, administratorAuthority);
  if (input.action !== GroupAction.Create) {
    const memberAuthority = { requiredRole: RequiredMemberPermission.Member, fresh };
    await activeMember(store, binding, input.memberId, memberAuthority);
  }
  const rows = await history(store, subject, binding.silo);
  checkHistory(rows, input.groupId);
  const retried = previous(rows, input, memberId);
  if (retried) {
    await fresh();
    return retried;
  }
  editable(rows, input);
  const event = serverEvent({
    commandId: input.commandId, subject, silo: binding.silo,
    type: groupEvents[input.action], data: eventData(input, memberId),
    principal: { kind: 'human' as const, id: memberId },
  });
  await fresh();
  const expectedSequence = rows.at(-1)?.sequence ?? 0;
  const result = await store.append({ expectedSequence, event });
  if (result.status === 'unavailable') {
    // The failed append already carries the original cause for the error.
    throw new Error('Group append unavailable', result);
  }
  if (result.status === 'rejected')
    throw new Error('Group append rejected');
  const updatedRows = await history(store, subject, binding.silo);
  const completed = previous(updatedRows, input, memberId);
  if (completed)
    return completed;
  throw new GroupConflict('Concurrent group change; reload');
}

/** Reject history belonging to a different group. */
function checkHistory(rows: StoredEvent[], groupId: string)
{
  for (const row of rows) {
    const data = recordedGroup.parse(row.event.data);
    if (data.teamId !== groupId)
      throw new GroupRefused('Group history mismatch');
  }
}

/** Identify the event that created the group. */
function isCreated(row: StoredEvent)
{
  return row.event.type === groupEvents[GroupAction.Create];
}

/** Check group existence and current membership before applying the command. */
function editable(rows: StoredEvent[], input: GroupCommand)
{
  const created = rows.find(isCreated);
  if (input.action === GroupAction.Create) {
    if (rows.length > 0)
      throw new GroupConflict('Group already exists');
    return;
  }
  if (!created)
    throw new GroupConflict('Group unavailable');
  const targetMemberId = input.memberId;

  /** Select the membership change for the requested person. */
  function matchesMember(row: StoredEvent)
  {
    if (!row.event.type.startsWith(membershipEventPrefix))
      return false;
    const data = recordedMember.parse(row.event.data);
    return data.memberId === targetMemberId;
  }
  const current = rows.findLast(matchesMember);
  for (const record of [created, current]) {
    if (!record)
      continue;
    const source = recordedSource.parse(record.event.data);
    if (source.membershipSource === sources.identity_provider)
      throw new GroupRefused('Membership is managed by the identity provider');
  }
}
