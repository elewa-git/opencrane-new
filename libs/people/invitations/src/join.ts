/**
 * @file Accept an invitation and record the new member.
 *
 * The inviter must still be an owner or admin at that moment. The append also fails if another
 * invitation for the same account was accepted first.
 */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordMemberRefusal, refusalDigest } from './refusals.ts';
import { randomUUID } from 'node:crypto';
import { readActiveIdentity } from './admission.ts';
import { currentMembership } from '@opencrane/people-ownership/state';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Query } from '@opencrane/projections/db';
import { pending, retry, validateHistory } from './invitation-acceptance.logic.ts';
import type { JoinInput } from './models/join-input.model.ts';
import type { JoinContext } from './models/join-context.model.ts';
import type { JoinResult } from './models/join-result.model.ts';
import type { Invitation } from './models/invitation.model.ts';

/** Name the event store operations needed to accept an invitation. */
export type JoinStore = Pick<EventStore, 'readStream' | 'append' | 'head' | 'clock'>;
type Outcome = JoinResult | { status: 'unavailable'; cause: unknown };

/** Limit each member history read while checking an invitation. */
async function history(store: JoinStore, subject: string): Promise<StoredEvent[]> {
  const events: StoredEvent[] = [];
  // Bound the history read as well as the adapter's bounded append retries.
  for await (const stored of store.readStream(subject, 1, performance.now() + 10_000)) {
    events.push(stored);
  }
  return events;
}

/** Use the route's checked identity and configured silo instead of request-body claims. */
export async function joinMember(
  store: JoinStore, input: JoinInput, context: JoinContext, now: () => Date, db?: Query,
): Promise<Outcome> {
  try {
    const subject = `member-${input.memberId}`;
    const events = await history(store, subject);
    const refused = validateHistory(events, input, context);
    if (refused) return recordJoinRefusal(store, input, context, refused, now());
    const previous = retry(events, input, context);
    if (previous) return recordJoinRefusal(store, input, context, previous, now());
    const confirmed = await confirmInvitation(store, events, input, context, now, db);
    if ('status' in confirmed) {
      return recordJoinRefusal(store, input, context, confirmed, now());
    }
    const invitation = confirmed.invitation;
    const id = randomUUID();
    const condition = joinCondition(events, confirmed);
    const command = {
      ...condition,
      event: serverEvent({
        id, commandId: input.commandId, type: 'member.joined',
        time: now().toISOString(), subject, silo: context.silo,
        principal: { kind: 'human', id: context.sub },
        data: joinData(input, invitation, context),
      }),
    };
    const result = await store.append(command);
    if (result.status === 'unavailable') return result;
    if (result.status === 'rejected') throw new Error(`Join append rejected: ${result.reason}`);
    // The adapter can recognise a concurrent retry itself. Read the durable id
    // to distinguish our append from that earlier success, without another write.
    const after = await history(store, subject);
    const invalid = validateHistory(after, input, context);
    if (invalid) return invalid;
    const completed = retry(after, input, context);
    if (completed?.status === 'already_joined') {
      const ours = after.some((stored) => stored.sequence === completed.sequence && stored.event.id === id);
      return { ...completed, status: ours ? 'joined' : 'already_joined' };
    }
    if (completed) return completed;
    if (result.status === 'conflict') return { status: 'refused', reason: 'concurrent_change' };
    throw new Error('Join append was not found in its stream');
  } catch (cause) {
    return { status: 'unavailable', cause };
  }
}

/** Keep the position used to exclude a second admission for this account. */
function joinCondition(events: StoredEvent[], confirmed: ConfirmedInvitation) {
  if (confirmed.memberSequence !== undefined) {
    return {
      expectedSequence: confirmed.memberSequence,
      expectedSubject: 'member-*',
      deadline: confirmed.deadline,
    };
  }
  const expectedSequence = events.at(-1)?.sequence ?? 0;
  return { expectedSequence, deadline: confirmed.deadline };
}

/** Save the account on acceptance when the invitation named only an email address. */
function joinData(input: JoinInput, invitation: Invitation, context: JoinContext) {
  const personalAssistant = invitation.personalAssistant ?? 'provision';
  const identity = { issuer: context.issuer, sub: context.sub };
  const binding = invitation.invitedIdentity ? {} : { identity };
  return {
    ...binding,
    memberId: input.memberId,
    invitationId: input.invitationId,
    displayName: input.displayName,
    email: invitation.email,
    role: invitation.role,
    personalAssistant,
  };
}

interface ConfirmedInvitation {
  invitation: Invitation;
  memberSequence: number | undefined;
  deadline: number;
}

/** Recheck the inviter’s authority and invitation expiry before joining. */
async function confirmInvitation(store: JoinStore, events: StoredEvent[], input: JoinInput,
  context: JoinContext, now: () => Date, db?: Query): Promise<ConfirmedInvitation | JoinResult>
{
  const invitation = pending(events, input, context, now());
  if ('status' in invitation) return invitation;
  let memberSequence: number | undefined;
  if (!invitation.invitedIdentity) {
    const identity = await confirmEmailIdentity(store, events, input, context, now, db);
    if ('status' in identity) return identity;
    memberSequence = identity.memberSequence;
  }
  const subjects = [
    `member-${input.memberId}`, `member-${invitation.invitedBy}`, `ownership-${context.silo}`,
  ];
  const fresh = await authorityFence(store, performance.now(), subjects);
  const inviter = await currentMembership(store, context.silo, invitation.invitedBy, fresh);
  if (!['owner', 'admin'].includes(inviter.role)) {
    return { status: 'refused', reason: 'inviter_authority_ended' };
  }
  // Recheck access and expiry just before the conditional append.
  try {
    await fresh();
  } catch (error) {
    if (!(error instanceof Error) || !isAuthorityChanged(error)) {
      throw error;
    }
    // Explain a confirmed inviter removal or demotion as an access refusal.
    // Keep store errors and other concurrent changes unavailable.
    const latestInviter = await currentMembership(
      store, context.silo, invitation.invitedBy, fresh);
    if (!['owner', 'admin'].includes(latestInviter.role)) {
      return { status: 'refused', reason: 'inviter_authority_ended' };
    }
    // Explain a competing join for both identity-bound and email invitations.
    const rechecked = await changedEmailInvitation(store, input, context, now());
    if (rechecked) return rechecked;
    throw error;
  }
  if (memberSequence !== undefined) {
    const latest = await store.head('member-*', fresh.deadline);
    if (latest !== memberSequence) {
      const rechecked = await changedEmailInvitation(store, input, context, now());
      return rechecked ?? { status: 'refused', reason: 'concurrent_change' };
    }
  }
  const checked = pending(events, input, context, now());
  if ('status' in checked) return checked;
  // Keep the same member position in the append so another invitation cannot join this account.
  return { invitation: checked, memberSequence, deadline: fresh.deadline };
}

/** Exclude another active membership and a concurrent invitation renewal. */
async function confirmEmailIdentity(
  store: JoinStore, events: StoredEvent[], input: JoinInput,
  context: JoinContext, now: () => Date, db?: Query,
): Promise<{ memberSequence: number } | JoinResult> {
  if (!db) return { status: 'unavailable' };
  const account = { issuer: context.issuer, sub: context.sub };
  const identity = await readActiveIdentity(store, db, context.silo, account, now());
  if (identity.status === 'backlog') {
    return { status: 'unavailable' };
  }
  if (identity.status !== 'none') {
    return { status: 'refused', reason: 'already_member' };
  }
  // Keep the invitation unchanged through the account check. Its captured member
  // position protects later changes, but cannot detect an earlier renewal.
  const invitationSequence = events.at(-1)?.sequence ?? 0;
  const latestInvitation = await store.head(`member-${input.memberId}`,
    performance.now() + 10_000);
  if (latestInvitation !== invitationSequence) {
    const rechecked = await changedEmailInvitation(store, input, context, now());
    return rechecked ?? { status: 'refused', reason: 'concurrent_change' };
  }
  return { memberSequence: identity.memberSequence };
}

/** Check whether an intervening change was a matching join or a refusal. */
async function changedEmailInvitation(store: JoinStore, input: JoinInput,
  context: JoinContext, now: Date): Promise<JoinResult | undefined> {
  const events = await history(store, `member-${input.memberId}`);
  const refused = validateHistory(events, input, context);
  if (refused) return refused;
  const previous = retry(events, input, context);
  if (previous) return previous;
  const invitation = pending(events, input, context, now);
  if ('status' in invitation) return invitation;
  return undefined;
}

/** Record eligible refusals before any join append without exposing the account. */
async function recordJoinRefusal(store: JoinStore, input: JoinInput, context: JoinContext,
  result: JoinResult, time: Date): Promise<JoinResult> {
  if (result.status !== 'refused' || ['wrong_silo', 'invalid_history',
    'command_id_reused'].includes(result.reason)) {
    return result;
  }
  // Hide the account details and save refusal evidence only before any join append.
  const actor = refusalDigest([context.silo, context.issuer, context.sub]);
  const recorded = await recordMemberRefusal(store, context.silo,
    actor, 'join', input, result.reason, time);
  return { ...result, recorded };
}
