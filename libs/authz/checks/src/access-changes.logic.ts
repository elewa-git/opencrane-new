/** @file Decide which new events change access and which can be ignored during a check. */
import { changesTeamMembership } from '@opencrane/events-people-membership';
import { ToolAdmissionEventType } from '@opencrane/events-tools-calls/dispatch';
import { FileEventType } from '@opencrane/events-files/names';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { data } from '@opencrane/events-envelope/fields';
import { memberStateTypes } from './member-state-types.ts';
import { matchesGrantKind } from '@opencrane/authz-grants/grant-recipients';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { MemberEvent } from '@opencrane/events-people-membership/records';

/** List what a running turn may report without changing who has access. */
export const outputReportTypes: readonly string[] = [
  'agent.command_ran', FileEventType.Changed, 'agent.reasoning_summarised',
  'agent.message_delta', 'agent.message_completed', 'agent.output_lost',
  'agent.tool_call_started', 'agent.tool_call_finished', 'agent.native_consent_refused',
  'agent.native_request_refused',
];

/** Recognise the existing refusal reported when access changes. */
export function isAuthorityChanged(error: unknown) {
  return error instanceof Error && error.message === 'Authority changed';
}

/** Distinguish membership and participation changes from ordinary chat activity. */
export function changesChatAccess(subject: string, type: string)
{
  if (subject.startsWith('conversation-')) {
    return type === ConversationEventType.Created || type === ConversationEventType.ParticipantAdded ||
      type === ConversationEventType.ParticipantRemoved;
  }
  if (subject.startsWith('member-')) {
    return memberStateTypes.includes(type);
  }
  return true;
}

/** Ignore an event only when it cannot change access for this decision. */
export function unrelatedDecisionEvent(event: EventEnvelope, requesterId: string,
  grantees: Set<string>)
{
  const fields = data(event);
  // Keep another admitted call from changing this call's tool access.
  if (event.subject.startsWith('mcp-') && event.type === ToolAdmissionEventType.DispatchAdmitted) {
    return true;
  }
  if (event.type === GrantEventType.Given || event.type === GrantEventType.Revoked) {
    // Refuse team grant changes because they may alter this person's access.
    return fields['granteeKind'] !== GranteeKind.Team && !matchesGrantKind(fields, grantees);
  }
  if (event.subject.startsWith('ownership-')) {
    const changesOwner = event.type === OwnershipEventType.Transferred ||
      event.type === OwnershipEventType.SteppedDown;
    return changesOwner && fields['memberId'] !== requesterId;
  }
  if (event.subject.startsWith('member-')) {
    return event.type === MemberEvent.Invited;
  }
  if (event.subject.startsWith('team-')) {
    const changesMembership = changesTeamMembership(event.type);
    return changesMembership && fields['memberId'] !== requesterId;
  }
  return false;
}
