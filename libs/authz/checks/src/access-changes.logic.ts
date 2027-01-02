/** @file Decide which new events change access and which can be ignored during a check. */
import { ChatStream } from '@opencrane/events-conversations/identity';
import { AuthorityFailure } from '@opencrane/authz/models/permission-status';
import { matchesGrantKind } from '@opencrane/authz-grants/grant-recipients';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { data } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { FileEventType } from '@opencrane/events-files/names';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { MembershipStream, changesTeamMembership } from '@opencrane/events-people-membership';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { ToolAdmissionEventType } from '@opencrane/events-tools-calls/dispatch';

import { memberStateTypes } from './member-state-types.ts';

/** List what a running turn may report without changing who has access. */
export const outputReportTypes: readonly string[] = [
  ComputerReportType.CommandRan, FileEventType.Changed, ComputerReportType.ReasoningSummarised,
  ComputerReportType.MessageDelta, ComputerReportType.MessageCompleted, ComputerReportType.OutputLost,
  ComputerReportType.ToolCallStarted, ComputerReportType.ToolCallFinished,
  ComputerReportType.NativeConsentRefused, ComputerReportType.NativeRequestRefused,
];

/** Recognise a changed permission. Text retained after an uncertain append is not proof. */
export function isAuthorityChanged(error: Error | string)
{
  return error instanceof Error && error.message === AuthorityFailure.Changed;
}

/** Distinguish membership and participation changes from ordinary chat activity. */
export function changesChatAccess(subject: string, type: string)
{
  if (subject.startsWith(`${ChatStream.Conversation}-`)) {
    return type === ConversationEventType.Created || type === ConversationEventType.ParticipantAdded ||
      type === ConversationEventType.ParticipantRemoved;
  }
  if (subject.startsWith(`${MembershipStream.Member}-`)) {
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
  if (event.subject.startsWith(`${MembershipStream.Member}-`)) {
    return event.type === MemberEvent.Invited;
  }
  if (event.subject.startsWith(`${MembershipStream.Team}-`)) {
    const changesMembership = changesTeamMembership(event.type);
    return changesMembership && fields['memberId'] !== requesterId;
  }
  return false;
}
