import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Binding } from '@opencrane/authz';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';

const access = vi.hoisted(() => ({
  currentMembership: vi.fn(),
  checkApplied: vi.fn(),
}));

vi.mock('@opencrane/models', async (importOriginal) => {
  const models = await importOriginal<typeof import('@opencrane/models')>();
  return { ...models, currentMembership: access.currentMembership };
});

vi.mock('@opencrane/authz', async (importOriginal) => {
  const authz = await importOriginal<typeof import('@opencrane/authz')>();
  return { ...authz, memberAuthorisation: () => ({ checkApplied: access.checkApplied }) };
});

import { invitationActor } from '../src/members/invitation-access.ts';

const claimTime = new Date('2026-12-01T12:00:00.000Z');
const claimIdentity = { issuer: 'https://issuer.example.test', sub: 'owner-subject' };
let nats: Awaited<ReturnType<typeof natsFixture>>;
let store: EventStore;

type ClaimCase = {
  name: string;
  facts: StoredEvent[];
  role: string;
  account: { issuer: string; sub: string };
};

function ownerClaim(
  identity = claimIdentity,
  type = 'silo.owner_bootstrapped',
  time = claimTime.toISOString(),
): StoredEvent {
  const base = event('claim-event', 'member-bootstrap-owner', type);
  return {
    sequence: 1,
    event: {
      ...base,
      time,
      principal: { kind: 'human', id: identity.sub },
      data: {
        memberId: 'bootstrap-owner',
        email: 'owner@example.test',
        displayName: 'First owner',
        role: 'owner',
        identity,
      },
    },
  };
}

function claimCases(): ClaimCase[] {
  const claim = ownerClaim();
  const oldClaim = structuredClone(claim);
  oldClaim.event.time = new Date(claimTime.getTime() - 30_000).toISOString();
  const futureClaim = structuredClone(claim);
  futureClaim.event.time = new Date(claimTime.getTime() + 1).toISOString();
  const wrongTypeClaim = structuredClone(claim);
  wrongTypeClaim.event.type = 'member.joined';
  const wrongIssuer = { ...claimIdentity, issuer: 'https://other.example.test' };
  const wrongIssuerClaim = ownerClaim(wrongIssuer);

  return [
    { name: 'missing claim', facts: [], role: 'owner', account: claimIdentity },
    { name: 'wrong claim type', facts: [wrongTypeClaim], role: 'owner', account: claimIdentity },
    { name: 'old claim', facts: [oldClaim], role: 'owner', account: claimIdentity },
    { name: 'future claim', facts: [futureClaim], role: 'owner', account: claimIdentity },
    { name: 'wrong claim issuer', facts: [wrongIssuerClaim], role: 'owner', account: claimIdentity },
    { name: 'wrong claim subject', facts: [claim], role: 'owner',
      account: { ...claimIdentity, sub: 'another-subject' } },
    { name: 'claim without owner role', facts: [claim], role: 'admin', account: claimIdentity },
  ];
}

function membershipFor(testCase: ClaimCase) {
  return {
    role: testCase.role,
    facts: testCase.facts,
    ownership: [],
    confirmations: [],
    positions: new Map<string, number>(),
  };
}

function invitationOptions() {
  const binding: Binding = {
    apiUrl: 'http://openfga.test',
    storeId: 'store',
    authorizationModelId: 'model',
    silo: 'test',
  };
  function memberId() {
    return Promise.resolve('bootstrap-owner');
  }
  const options = {
    silo: 'test',
    store,
    binding,
    feed: { memberId },
  } satisfies Parameters<typeof invitationActor>[0];
  return options;
}

async function refusesToWaitForAnUnrelatedOrInvalidClaim(testCase: ClaimCase) {
  access.currentMembership.mockResolvedValue(membershipFor(testCase));
  const actor = await invitationActor(invitationOptions(), testCase.account, claimTime,
    createLogger('invitation-access-test', { level: 'silent' }));
  expect(actor).toBe('bootstrap-owner');
  expect(access.checkApplied).not.toHaveBeenCalled();
}

beforeAll(async () => {
  nats = await natsFixture();
  store = nats.store;
});

afterAll(async () => {
  await nats?.close();
});

beforeEach(() => {
  access.currentMembership.mockReset();
  access.checkApplied.mockReset();
  access.checkApplied.mockResolvedValue({ allowed: true });
});

it.each(claimCases())('does not wait on a $name when the first owner invites',
  refusesToWaitForAnUnrelatedOrInvalidClaim);
