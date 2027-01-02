/** @file Tell chat access checks whether someone is still an active member of the silo. */
import { z } from 'zod';

import { MembershipStream } from '@opencrane/events-people-membership';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { authorityDeadline } from '@opencrane/authz-checks/authority-deadline';
import { activeSiloMembershipRequiredMessage } from '@opencrane/people-access/paying-group';
import {
  readStreamSummary,
  WrongSiloError,
  type SummaryKind,
} from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';

import { ParticipationRefused } from './participation-refusals.logic.ts';

type Membership = { active: boolean };

/** Require a saved join before treating a member as active. */
function emptyMembership(): Membership {
  return { active: false };
}

/** Verify the member identity before applying a join or removal. */
function addMembership(membership: Membership, row: StoredEvent)
{
  const memberFields = { memberId: z.string() };
  const memberSchema = z.object(memberFields);
  const member = memberSchema.parse(row.event.data);
  const memberId = member.memberId;
  if (row.event.subject !== `${MembershipStream.Member}-${memberId}`) {
    throw new Error('Membership history changed');
  }
  if (row.event.type === MemberEvent.Joined || row.event.type === MemberEvent.OwnerBootstrapped) {
    membership.active = true;
  }
  if (row.event.type === MemberEvent.Removed) {
    membership.active = false;
  }
}

/** Share the current membership status without exposing the mutable summary. */
function membershipActive(membership: Membership) {
  return membership.active;
}

const membershipKind: SummaryKind<Membership> = {
  name: 'chat-membership', keep: 256, empty: emptyMembership, add: addMembership,
};

/** Check membership without disclosing whether another silo knows the member. */
export async function chatMembership(store: Pick<EventStore, 'readStream' | 'clock'>, silo: string,
  memberId: string, deadline = authorityDeadline(performance.now()))
{
  try {
    return await readStreamSummary(store, silo, `${MembershipStream.Member}-${memberId}`,
      membershipKind, deadline, membershipActive);
  } catch (error) {
    // Refuse foreign ids without revealing whether another silo has recorded them.
    if (error instanceof WrongSiloError) {
      const errorOptions = { cause: error };
      throw new ParticipationRefused(activeSiloMembershipRequiredMessage, errorOptions);
    }
    throw error;
  }
}
