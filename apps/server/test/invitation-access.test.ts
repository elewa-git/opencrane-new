import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';

function accessMocks() {
  return { currentMembership: vi.fn(), checkApplied: vi.fn(), delay: vi.fn() };
}
const access = vi.hoisted(accessMocks);

type ImportOriginal = <T>() => Promise<T>;
async function modelsModule(importOriginal: ImportOriginal) {
  const models = await importOriginal<typeof import('@opencrane/models')>();
  return { ...models, currentMembership: access.currentMembership };
}
function authorisation() {
  return { checkApplied: access.checkApplied };
}
async function authzModule(importOriginal: ImportOriginal) {
  const authz = await importOriginal<typeof import('@opencrane/authz')>();
  return { ...authz, memberAuthorisation: authorisation };
}
async function timersModule(importOriginal: ImportOriginal) {
  const timers = await importOriginal<typeof import('node:timers/promises')>();
  return { ...timers, setTimeout: access.delay };
}
vi.mock('@opencrane/models', modelsModule);
vi.mock('@opencrane/authz', authzModule);
vi.mock('node:timers/promises', timersModule);

import { invitationActor } from '../src/members/invitation-access.ts';

import { claimTime, claimIdentity, ownerClaim, ownershipSeed, invitationOptions } from './support/first-owner.ts';
let nats: Awaited<ReturnType<typeof natsFixture>>;
let store: EventStore;

type ClaimCase = {
  name: string;
  facts: StoredEvent[];
  role: string;
  account: { issuer: string; sub: string };
};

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
    ownership: [] as StoredEvent[],
    confirmations: [],
    positions: new Map<string, number>(),
  };
}

function bootstrapMember() {
  return Promise.resolve('bootstrap-owner');
}

async function refusesToWaitForAnUnrelatedOrInvalidClaim(testCase: ClaimCase) {
  const membership = membershipFor(testCase);
  access.currentMembership.mockResolvedValue(membership);
  const input = { store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  const loggerOptions = { level: 'silent' as const };
  const logger = createLogger('invitation-access-test', loggerOptions);
  const actor = await invitationActor(options, testCase.account, claimTime, logger);
  expect(actor).toBe('bootstrap-owner');
  expect(access.checkApplied).not.toHaveBeenCalled();
}

async function openStore() {
  nats = await natsFixture();
  store = nats.store;
}
async function closeStore() {
  await nats?.close();
}
function resetAccess() {
  access.currentMembership.mockReset();
  access.checkApplied.mockReset();
  access.delay.mockReset();
  access.delay.mockRejectedValue(new Error('Unexpected invitation wait'));
  const applied = { allowed: true };
  access.checkApplied.mockResolvedValue(applied);
}
function restoreClock() {
  vi.restoreAllMocks();
}
beforeAll(openStore);
afterAll(closeStore);
beforeEach(resetAccess);
afterEach(restoreClock);

async function bypassesUnavailableBootstrapHistory() {
  const unavailable = new Error('Bootstrap history unavailable');
  access.currentMembership.mockRejectedValue(unavailable);
  function establishedMember() {
    return Promise.resolve('established-admin');
  }
  const input = { store, memberId: establishedMember };
  const options = invitationOptions(input);
  const loggerOptions = { level: 'silent' as const };
  const logger = createLogger('invitation-access-test', loggerOptions);
  const actor = await invitationActor(options, claimIdentity, claimTime, logger);
  expect(actor).toBe('established-admin');
  expect(access.currentMembership).not.toHaveBeenCalled();
  expect(access.checkApplied).not.toHaveBeenCalled();
}

async function stopsBeforeLateAccessBecomesReady() {
  const claim = ownerClaim();
  const testCase = { facts: [claim], role: 'owner', account: claimIdentity, name: 'pending' };
  const membership = membershipFor(testCase);
  access.currentMembership.mockResolvedValue(membership);
  const readyMembership = membershipForReadyClaim();
  let elapsedMs = 0;
  function elapsedTime() {
    return elapsedMs;
  }
  function poll(milliseconds: number) {
    expect(milliseconds).toBe(100);
    elapsedMs += milliseconds;
    return Promise.resolve();
  }
  function lateMember() {
    // Make access ready only after the five-second wait has ended.
    if (elapsedMs >= 5_000) {
      access.currentMembership.mockResolvedValue(readyMembership);
      return Promise.resolve('bootstrap-owner');
    }
    return Promise.resolve(undefined);
  }
  const timeSpy = vi.spyOn(performance, 'now');
  timeSpy.mockImplementation(elapsedTime);
  access.delay.mockImplementation(poll);
  const input = { store, memberId: lateMember };
  const options = invitationOptions(input);
  const loggerOptions = { level: 'silent' as const };
  const logger = createLogger('invitation-access-test', loggerOptions);
  const pending = invitationActor(options, claimIdentity, claimTime, logger);
  await expect(pending).rejects.toMatchObject({ dependency: 'members_projection' });
  expect(elapsedMs).toBe(4_900);
  expect(access.delay).toHaveBeenCalledTimes(49);
}

function membershipForReadyClaim() {
  const claim = ownerClaim();
  const testCase = { facts: [claim], role: 'owner', account: claimIdentity, name: 'ready' };
  const membership = membershipFor(testCase);
  membership.ownership = [ownershipSeed()];
  return membership;
}

async function logsEachPendingDependencyOnce() {
  const membership = membershipForReadyClaim();
  access.currentMembership.mockResolvedValue(membership);
  let polls = 0;
  function poll() {
    polls += 1;
    return Promise.resolve();
  }
  function receipt() {
    const result = { allowed: polls >= 3 };
    return Promise.resolve(result);
  }
  access.delay.mockImplementation(poll);
  access.checkApplied.mockImplementation(receipt);
  const input = { store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  const loggerOptions = { level: 'silent' as const };
  const logger = createLogger('invitation-access-test', loggerOptions);
  const warn = vi.spyOn(logger, 'warn');
  const actor = await invitationActor(options, claimIdentity, claimTime, logger);
  expect(actor).toBe('bootstrap-owner');
  expect(polls).toBe(3);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith({ dependency: 'openfga' },
    'First-owner invitation access is still being applied');
}

async function checksBothReceipts(pendingEventId: string) {
  const membership = membershipForReadyClaim();
  access.currentMembership.mockResolvedValue(membership);
  let polls = 0;
  function poll() {
    polls += 1;
    return Promise.resolve();
  }
  function receipt(eventId: string) {
    const allowed = eventId !== pendingEventId || polls > 0;
    const result = { allowed };
    return Promise.resolve(result);
  }
  access.delay.mockImplementation(poll);
  access.checkApplied.mockImplementation(receipt);
  const input = { store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  const loggerOptions = { level: 'silent' as const };
  const logger = createLogger('invitation-access-test', loggerOptions);
  const actor = await invitationActor(options, claimIdentity, claimTime, logger);
  expect(actor).toBe('bootstrap-owner');
  expect(polls).toBe(1);
  expect(access.checkApplied).toHaveBeenCalledWith('claim-event');
  expect(access.checkApplied).toHaveBeenCalledWith('seed-event');
}

async function waitsUntilOwnershipExists() {
  const readyMembership = membershipForReadyClaim();
  const pendingMembership = { ...readyMembership, ownership: [] };
  access.currentMembership.mockResolvedValue(pendingMembership);
  function poll() {
    access.currentMembership.mockResolvedValue(readyMembership);
    return Promise.resolve();
  }
  access.delay.mockImplementation(poll);
  const input = { store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  const loggerOptions = { level: 'silent' as const };
  const logger = createLogger('invitation-access-test', loggerOptions);
  const actor = await invitationActor(options, claimIdentity, claimTime, logger);
  expect(actor).toBe('bootstrap-owner');
  expect(access.delay).toHaveBeenCalledTimes(1);
  expect(access.checkApplied).toHaveBeenCalledWith('seed-event');
}

const invalidClaims = claimCases();
it.each(invalidClaims)('does not wait on a $name when the first owner invites',
  refusesToWaitForAnUnrelatedOrInvalidClaim);
it('lets an established actor bypass unavailable bootstrap history',
  bypassesUnavailableBootstrapHistory);
it('stops waiting before access becomes ready after five seconds', stopsBeforeLateAccessBecomesReady);
it('logs once while three polls wait for the same dependency', logsEachPendingDependencyOnce);

it.each(['claim-event', 'seed-event'])(
  'checks both the claim and ownership receipts when %s is pending', checksBothReceipts);

it('waits until the ownership worker saves the seed', waitsUntilOwnershipExists);
