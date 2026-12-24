/** @file Seed the first owner and invite a guest before the member projection catches up. */

import type { Binding } from '@opencrane/authz';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { event } from '@opencrane/event-store/testing';
import type { InvitationEmailOptions } from '@opencrane/people/invitation-access';

export const claimTime = new Date('2026-12-01T12:00:00.000Z');
export const claimIdentity = { issuer: 'https://issuer.example.test', sub: 'owner-subject' };
export const firstInvitation = {
  memberId: '67136e46-5d58-4b94-9519-0348e28c1eee',
  commandId: 'first-invitation',
  email: 'guest@example.test',
  role: 'member',
  expectedSequence: 0,
  personalAssistant: 'none',
};

export function ownerClaim(identity = claimIdentity): StoredEvent {
  const base = event('claim-event', 'member-bootstrap-owner', 'silo.owner_bootstrapped');
  const data = {
    memberId: 'bootstrap-owner',
    email: 'owner@example.test',
    displayName: 'First owner',
    role: 'owner',
    identity,
  };
  const saved = {
    ...base,
    time: claimTime.toISOString(),
    principal: { kind: 'human' as const, id: identity.sub },
    data,
  };
  return { sequence: 1, event: saved };
}

export function ownershipSeed(): StoredEvent {
  const base = event('seed-event', 'ownership-test', 'ownership.seeded');
  const data = { ownerIds: ['bootstrap-owner'] };
  const saved = { ...base, time: claimTime.toISOString(), data };
  return { sequence: 2, event: saved };
}

export interface InvitationFixtureOptions {
  store: EventStore;
  memberId: InvitationEmailOptions['feed']['memberId'];
}

function noRows<Row extends Record<string, unknown>>(): Promise<{ rows: Row[] }> {
  const rows: Row[] = [];
  return Promise.resolve({ rows });
}

function now() {
  return claimTime;
}

export function invitationOptions(input: InvitationFixtureOptions): InvitationEmailOptions {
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
