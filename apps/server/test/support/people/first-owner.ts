/** @file Seed the first owner and invite a guest before the member projection catches up. */

import type { Binding } from '@opencrane/authz/client';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/nats-broker-fixture';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole, PersonalAssistantChoice } from '@opencrane/events-people-membership';
import type { InvitationEmailOptions } from '@opencrane/people-invitations/access';
import { MemberRecord } from '../../people/wire/membership.ts';
import type { InvitationFixtureOptions } from './admission.types.ts';

/** Fix the invitation clock at the instant the owner claimed the installation. */
export const claimTime = new Date('2026-12-01T12:00:00.000Z');
/** Use the same issuer and subject to sign in as the person who made the claim. */
export const claimIdentity = { issuer: 'https://issuer.example.test', sub: 'owner-subject' };
/** Invite a guest before the newly claimed installation has any other members. */
export const firstInvitation = {
  memberId: '67136e46-5d58-4b94-9519-0348e28c1eee',
  commandId: 'first-invitation',
  email: 'guest@example.test',
  role: MemberRole.Member,
  expectedSequence: 0,
  personalAssistant: PersonalAssistantChoice.None,
};

/** Record the first owner with the identity supplied by this scenario. */
export function ownerClaim(identity = claimIdentity): StoredEvent
{
  const base = event('claim-event', 'member-bootstrap-owner', MemberRecord.Bootstrapped);
  const data = {
    memberId: 'bootstrap-owner',
    email: 'owner@example.test',
    displayName: 'First owner',
    role: MemberRole.Owner,
    identity,
  };
  const saved = {
    ...base,
    time: claimTime.toISOString(),
    principal: { kind: PrincipalKind.Human, id: identity.sub },
    data,
  };
  return { sequence: 1, event: saved };
}

/** Grant the first owner control of the organisation after the claim. */
export function ownershipSeed(): StoredEvent
{
  const base = event('seed-event', 'ownership-test', MemberRecord.Seeded);
  const data = { ownerIds: ['bootstrap-owner'] };
  const saved = { ...base, time: claimTime.toISOString(), data };
  return { sequence: 2, event: saved };
}

/** Return no projected members so the route has to check the saved claim. */
function noRows(): Promise<{ rows: never[] }>
{
  const rows: never[] = [];
  return Promise.resolve({ rows });
}

/** Keep both sides of the claim expiry check on the fixture clock. */
function now()
{
  return claimTime;
}

/** Check invitations against the supplied account and its stored membership history. */
export function invitationOptions(input: InvitationFixtureOptions): InvitationEmailOptions
{
  const binding: Binding = {
    apiUrl: 'http://openfga.test',
    storeId: 'store',
    authorizationModelId: 'model',
    silo: 'test',
  };
  const feed = { memberId: input.memberId };
  const db = { query: noRows };
  return { silo: 'test', store: input.store, binding, feed, db, now };
}
