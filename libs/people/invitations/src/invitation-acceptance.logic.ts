/** @file Decide whether this account may accept this invitation now. */
import { z } from 'zod';
import {
  MembershipStream,
  memberInvitedDataSchema, memberJoinedDataSchema, MemberRole,
} from '@opencrane/events-people-membership';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { MemberEvent, MemberRefusal } from '@opencrane/events-people-membership/records';
import { PrincipalKind } from '@opencrane/events-envelope';
import { InvitationJoinStatus } from '@opencrane/protocol-people-members';

import type { JoinInput } from './models/join-input.model.ts';
import type { JoinContext } from './models/join-context.model.ts';
import type { Invitation } from './models/invitation.model.ts';
import { JoinRefusal, type JoinResult } from './models/join-result.model.ts';

/** Recognise the event that invited a member. */
function isInvitation(row: StoredEvent): boolean
{
  return row.event.type === MemberEvent.Invited;
}

/** Match the original account and join details before returning a saved result. */
export function retry(events: StoredEvent[], input: JoinInput, context: JoinContext): JoinResult | undefined
{
  /** Find the event saved when this person first sent the request. */
  function sameRequest({ event }: StoredEvent)
  {
    return event.commandId === input.commandId
      && event.principal?.kind === PrincipalKind.Human && event.principal.id === context.sub;
  }
  const previous = events.find(sameRequest);
  if (!previous)
    return undefined;
  const earlier = events.slice(0, events.indexOf(previous));
  const invitation = earlier.findLast(isInvitation);
  const bound = memberInvitedDataSchema.safeParse(invitation?.event.data);
  const data = memberJoinedDataSchema.safeParse(previous.event.data);
  if (!bound.success)
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.WrongIdentity };
  const identity = bound.data.invitedIdentity ?? (data.success ? data.data.identity : undefined);
  if (identity?.issuer !== context.issuer || identity.sub !== context.sub) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.WrongIdentity };
  }
  if (previous.event.type !== MemberEvent.Joined || !data.success
    || data.data.invitationId !== input.invitationId || data.data.displayName !== input.displayName) {
    return { status: InvitationJoinStatus.Refused, reason: JoinRefusal.CommandIdReused };
  }
  return { status: InvitationJoinStatus.AlreadyJoined, memberId: input.memberId,
    sequence: previous.sequence };
}

/** Check the latest invitation, sign-in and expiry before accepting. */
export function pending(events: StoredEvent[], input: JoinInput, context: JoinContext, now: Date): Invitation | JoinResult
{
  const latest = events.at(-1);
  const invitation = events.findLast(isInvitation);
  if (!invitation)
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.UnknownInvitation };
  const data = memberInvitedDataSchema.parse(invitation.event.data);
  if (data.invitationId !== input.invitationId)
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.UnknownInvitation };
  if (!data.expiresAt)
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.UnboundInvitation };
  if (data.invitedIdentity && (data.invitedIdentity.issuer !== context.issuer
    || data.invitedIdentity.sub !== context.sub)) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.WrongIdentity };
  }
  const identityRefusal = checkEmailAndSignIn(context, data.email, now);
  if (identityRefusal)
    return identityRefusal;
  if (latest !== invitation)
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.InvitationNotPending };
  if (Date.parse(data.expiresAt) <= now.getTime())
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.ExpiredInvitation };
  const admission = admissionRefusal(events, data);
  if (admission) {
    return admission;
  }
  return data;
}

/** Avoid comparing unsupported email addresses. */
function isAscii(value: string): boolean {
  for (const character of value) {
    if (character.charCodeAt(0) > 127) {
      return false;
    }
  }
  return true;
}

/** Require the invited address and a recent verified sign-in. */
function checkEmailAndSignIn(context: JoinContext, invitedEmail: string,
  now: Date): JoinResult | undefined
{
  if (!context.email || context.emailVerified === undefined) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.SignInAgain };
  }
  const signedInEmail = context.email.trim();
  const invitationEmail = invitedEmail.trim();
  if (!isAscii(signedInEmail) || !isAscii(invitationEmail)) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.UnsupportedEmail };
  }
  const signedInAddress = signedInEmail.toLowerCase();
  const invitedAddress = invitationEmail.toLowerCase();
  if (context.emailVerified !== true || signedInAddress !== invitedAddress) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.WrongIdentity };
  }
  const signInAge = now.getTime() / 1000 - context.authTime;
  if (signInAge < 0 || signInAge > 3600) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.SignInAgain };
  }
  return undefined;
}

/** Recognise an admission that has ended. */
function isRemoval(row: StoredEvent): boolean
{
  return row.event.type === MemberEvent.Removed;
}

/** Reject a different identity or a removed account before checking a retry. */
export function validateHistory(events: StoredEvent[], input: JoinInput, context: JoinContext): JoinResult | undefined
{
  if (hasDifferentIdentity(events, context)) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.WrongIdentity };
  }
  /** Recognise an event saved for another silo. */
  function fromAnotherSilo({ event }: StoredEvent)
  {
    return event.silo !== context.silo;
  }
  if (events.some(fromAnotherSilo))
    return { status: InvitationJoinStatus.Refused, reason: JoinRefusal.WrongSilo };
  /** Recognise an event that does not name the invited member throughout. */
  function namesAnotherMember({ event }: StoredEvent)
  {
    const data = event.data;
    return event.subject !== `${MembershipStream.Member}-${input.memberId}` ||
      typeof data !== 'object' || data === null
      || data['memberId'] !== input.memberId;
  }
  if (events.some(namesAnotherMember))
    return { status: InvitationJoinStatus.Refused, reason: JoinRefusal.InvalidHistory };
  // Keep a removed admission closed, including repeats of its saved join.
  if (events.some(isRemoval)) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.AccessRemoved };
  }
  return undefined;
}

/** Find events that began or ended a membership. */
function isMembershipAdmission(row: StoredEvent)
{
  const type = row.event.type;
  return type === MemberEvent.Joined || type === MemberEvent.OwnerBootstrapped ||
    type === MemberEvent.Removed;
}

/** Keep owner appointments and past memberships outside invitation acceptance. */
function admissionRefusal(events: StoredEvent[], invitation: Invitation): JoinResult | undefined
{
  // Accepting an invitation adds a member. Choosing an owner is recorded in the
  // ownership event history.
  if (invitation.role === MemberRole.Owner) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.OwnershipStreamRequired };
  }
  // Keep old access with the old member id. A return needs a new admission.
  const membership = events.findLast(isMembershipAdmission);
  if (membership) {
    return { status: InvitationJoinStatus.Refused, reason: MemberRefusal.InvitationNotPending };
  }
  return undefined;
}

/** Check the issuer and account on every saved identity. */
function hasDifferentIdentity(events: StoredEvent[], context: JoinContext) {
  for (const row of events) {
    const fields = identityHistorySchema.parse(row.event.data);
    const identity = fields.invitedIdentity ?? fields.identity;
    if (identity && (identity.issuer !== context.issuer || identity.sub !== context.sub)) {
      return true;
    }
  }
  return false;
}

const identityHistorySchema = z.object({
  identity: z.object({ issuer: z.string(), sub: z.string() }).optional(),
  invitedIdentity: z.object({ issuer: z.string(), sub: z.string() }).optional(),
});
