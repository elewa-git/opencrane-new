import { afterAll, afterEach, assert, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';

function accessMocks()
{
  return { currentMembership: vi.fn(), checkApplied: vi.fn(), delay: vi.fn() };
}
const access = vi.hoisted(accessMocks);

async function membershipModule(importOriginal: () => Promise<typeof import('@opencrane/people/ownership/state')>)
{
  const membership = await importOriginal();
  return { ...membership, currentMembership: access.currentMembership };
}
function authorisation()
{
  return { checkApplied: access.checkApplied };
}
async function authzModule(importOriginal: () => Promise<typeof import('@opencrane/authz/members')>)
{
  const authz = await importOriginal();
  return { ...authz, memberAuthorisation: authorisation };
}
async function timersModule(importOriginal: () => Promise<typeof import('node:timers/promises')>)
{
  const timers = await importOriginal();
  return { ...timers, setTimeout: access.delay };
}
vi.mock('@opencrane/people/ownership/state', membershipModule);
vi.mock('@opencrane/authz/members', authzModule);
vi.mock('node:timers/promises', timersModule);

import { invitationActor } from '@opencrane/people/invitation-access';

import { claimTime, claimIdentity, ownerClaim, ownershipSeed, invitationOptions }
  from '../../support/people/first-owner.ts';
const loggerOptions = { level: 'silent' as const };
const logger = createLogger('invitation-access-test', loggerOptions);
let nats: Awaited<ReturnType<typeof natsFixture>>;
let store: EventStore;

// Keep the expected invitation roles and event independent of the production validators.
const ClaimRole = {
  Owner: 'owner',
  Admin: 'admin',
} as const;
const unrelatedJoinEvent = 'member.joined';

type ClaimCase = {
  name: string;
  facts: StoredEvent[];
  role: typeof ClaimRole[keyof typeof ClaimRole];
  account: { issuer: string; sub: string };
};

function claimCases(): ClaimCase[]
{
  const claim = ownerClaim();
  const oldClaim = structuredClone(claim);
  oldClaim.event.time = new Date(claimTime.getTime() - 30_000).toISOString();
  const futureClaim = structuredClone(claim);
  futureClaim.event.time = new Date(claimTime.getTime() + 1).toISOString();
  const wrongTypeClaim = structuredClone(claim);
  wrongTypeClaim.event.type = unrelatedJoinEvent;
  const wrongIssuer = { ...claimIdentity, issuer: 'https://other.example.test' };
  const wrongIssuerClaim = ownerClaim(wrongIssuer);

  return [
    { name: 'missing claim', facts: [], role: ClaimRole.Owner, account: claimIdentity },
    { name: 'wrong claim type', facts: [wrongTypeClaim], role: ClaimRole.Owner, account: claimIdentity },
    { name: 'old claim', facts: [oldClaim], role: ClaimRole.Owner, account: claimIdentity },
    { name: 'future claim', facts: [futureClaim], role: ClaimRole.Owner, account: claimIdentity },
    { name: 'wrong claim issuer', facts: [wrongIssuerClaim], role: ClaimRole.Owner, account: claimIdentity },
    { name: 'wrong claim subject', facts: [claim], role: ClaimRole.Owner,
      account: { ...claimIdentity, sub: 'another-subject' } },
    { name: 'claim without owner role', facts: [claim], role: ClaimRole.Admin, account: claimIdentity },
  ];
}

function membershipFor(testCase: ClaimCase)
{
  const ownership: StoredEvent[] = [];
  return {
    role: testCase.role,
    facts: testCase.facts,
    ownership,
    confirmations: [],
    positions: new Map<string, number>(),
  };
}

function bootstrapMember()
{
  return Promise.resolve('bootstrap-owner');
}

async function refusesToWaitForAnUnrelatedOrInvalidClaim(testCase: ClaimCase)
{
  const membership = membershipFor(testCase);
  access.currentMembership.mockResolvedValue(membership);
  const input = { store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  const actor = await invitationActor(options, testCase.account, claimTime, logger);
  assert.equal(actor, 'bootstrap-owner');
  const receipts = expect(access.checkApplied);
  receipts.not.toHaveBeenCalled();
}

async function openStore()
{
  nats = await natsFixture();
  store = nats.store;
}
async function closeStore()
{
  await nats?.close();
}
function resetAccess()
{
  access.currentMembership.mockReset();
  access.checkApplied.mockReset();
  access.delay.mockReset();
  const unexpectedWait = new Error('Unexpected invitation wait');
  access.delay.mockRejectedValue(unexpectedWait);
  const applied = { allowed: true };
  access.checkApplied.mockResolvedValue(applied);
}
function restoreClock()
{
  vi.restoreAllMocks();
}
beforeAll(openStore);
afterAll(closeStore);
beforeEach(resetAccess);
afterEach(restoreClock);

async function bypassesUnavailableBootstrapHistory()
{
  const unavailable = new Error('Bootstrap history unavailable');
  access.currentMembership.mockRejectedValue(unavailable);
  function establishedMember()
  {
    return Promise.resolve('established-admin');
  }
  const input = { store, memberId: establishedMember };
  const options = invitationOptions(input);
  const actor = await invitationActor(options, claimIdentity, claimTime, logger);
  assert.equal(actor, 'established-admin');
  const membership = expect(access.currentMembership);
  membership.not.toHaveBeenCalled();
  const receipts = expect(access.checkApplied);
  receipts.not.toHaveBeenCalled();
}

async function stopsBeforeLateAccessBecomesReady()
{
  const claim = ownerClaim();
  const testCase = { facts: [claim], role: ClaimRole.Owner, account: claimIdentity, name: 'pending' };
  const membership = membershipFor(testCase);
  access.currentMembership.mockResolvedValue(membership);
  const readyMembership = membershipForReadyClaim();
  let elapsedMs = 0;
  function elapsedTime()
  {
    return elapsedMs;
  }
  function poll(milliseconds: number)
  {
    assert.equal(milliseconds, 100);
    elapsedMs += milliseconds;
    return Promise.resolve();
  }
  function lateMember()
  {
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
  const pending = invitationActor(options, claimIdentity, claimTime, logger);
  const refusal = expect(pending);
  await refusal.rejects.toMatchObject({ dependency: 'members_projection' });
  assert.equal(elapsedMs, 4_900);
  const waits = expect(access.delay);
  waits.toHaveBeenCalledTimes(49);
}

function membershipForReadyClaim()
{
  const claim = ownerClaim();
  const testCase = { facts: [claim], role: ClaimRole.Owner, account: claimIdentity, name: 'ready' };
  const membership = membershipFor(testCase);
  const seed = ownershipSeed();
  membership.ownership = [seed];
  return membership;
}

async function logsEachPendingDependencyOnce()
{
  const membership = membershipForReadyClaim();
  access.currentMembership.mockResolvedValue(membership);
  let polls = 0;
  function poll()
  {
    polls += 1;
    return Promise.resolve();
  }
  function receipt()
  {
    const result = { allowed: polls >= 3 };
    return Promise.resolve(result);
  }
  access.delay.mockImplementation(poll);
  access.checkApplied.mockImplementation(receipt);
  const input = { store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  const warn = vi.spyOn(logger, 'warn');
  const actor = await invitationActor(options, claimIdentity, claimTime, logger);
  assert.equal(actor, 'bootstrap-owner');
  assert.equal(polls, 3);
  const warnings = expect(warn);
  warnings.toHaveBeenCalledTimes(1);
  warnings.toHaveBeenCalledWith({ dependency: 'openfga' },
    'First-owner invitation access is still being applied');
}

async function checksBothReceipts(pendingEventId: string)
{
  const membership = membershipForReadyClaim();
  access.currentMembership.mockResolvedValue(membership);
  let polls = 0;
  function poll()
  {
    polls += 1;
    return Promise.resolve();
  }
  function receipt(eventId: string)
  {
    const allowed = eventId !== pendingEventId || polls > 0;
    const result = { allowed };
    return Promise.resolve(result);
  }
  access.delay.mockImplementation(poll);
  access.checkApplied.mockImplementation(receipt);
  const input = { store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  const actor = await invitationActor(options, claimIdentity, claimTime, logger);
  assert.equal(actor, 'bootstrap-owner');
  assert.equal(polls, 1);
  const receipts = expect(access.checkApplied);
  receipts.toHaveBeenCalledWith('claim-event');
  receipts.toHaveBeenCalledWith('seed-event');
}

async function waitsUntilOwnershipExists()
{
  const readyMembership = membershipForReadyClaim();
  const pendingMembership = { ...readyMembership, ownership: [] };
  access.currentMembership.mockResolvedValue(pendingMembership);
  function poll()
  {
    access.currentMembership.mockResolvedValue(readyMembership);
    return Promise.resolve();
  }
  access.delay.mockImplementation(poll);
  const input = { store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  const actor = await invitationActor(options, claimIdentity, claimTime, logger);
  assert.equal(actor, 'bootstrap-owner');
  const waits = expect(access.delay);
  waits.toHaveBeenCalledTimes(1);
  const receipts = expect(access.checkApplied);
  receipts.toHaveBeenCalledWith('seed-event');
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
