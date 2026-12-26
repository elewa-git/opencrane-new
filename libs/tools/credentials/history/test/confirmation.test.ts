/** @file Replay fixed consent and renewal IDs from the original personal profile records. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';

import { foldConnection, profileSubject } from '../src/personal.ts';

const silo = 'test';
const subject = 'connection-member-reports-work';
const source = 'opencrane-server';
const userId = 'member';
const serverId = 'reports';
const profile = 'work';
const connectionId = 'installed';
const owner = 'personal';
const timeMs = 1_764_532_984_000;
const recordedAt = new Date(timeMs);
const time = recordedAt.toISOString();
const claimLifetimeMs = 60_000;
const initialTokenLifetimeMs = 120_000;
const renewalExtensionMs = 60_000;
const appendUntil = timeMs + claimLifetimeMs;
const fields = { userId, serverId, profile, connectionId };
const identity = { secretRef: 'secret:synthetic', uid: 'uid', resourceVersion: '1' };

/** Match the original account stream used by both sign-in and renewal. */
function savedProfileStream()
{
  assert.equal(profileSubject(fields), subject);
  const otherMember = { ...fields, userId: 'another' };
  const otherServer = { ...fields, serverId: 'calendar' };
  const otherProfile = { ...fields, profile: 'second' };
  assert.equal(profileSubject(otherMember), 'connection-another-reports-work');
  assert.equal(profileSubject(otherServer), 'connection-member-calendar-work');
  assert.equal(profileSubject(otherProfile), 'connection-member-reports-second');
}

it('keeps personal profile streams separate by member, installation and profile', savedProfileStream);

/** Use the original sign-in fields independently of the event catalogue. */
const Recorded = {
  /** Identify the person whose account is being saved. */
  Human: 'human',
  /** Start a new sign-in. */
  StartConsent: 'consent',
  /** Extend the existing sign-in. */
  RenewToken: 'renew',
  /** Activate only the account returned by the exchange. */
  Confirmation: 'oauth_confirmed',
  /** Record the worker authorised to exchange one attempt. */
  ExchangeClaimed: 'connection.oauth_exchange_claimed',
} as const;

const principal = { kind: Recorded.Human, id: userId };
const configurationDigest = 'c'.repeat(64);
const scopes = ['openid', 'read'];
const workerId = 'worker';

/** Keep these IDs independent of the current operation ID calculation. */
const consent = {
  command: Recorded.StartConsent,
  event: 'connection.oauth_started',
  saved: 'connection.created',
  purpose: 'consent',
  attempt: '97c86de33573619925a9bb938c83027e9eb33749571f16b43768a22e2c0a8bd1',
  claim: '9f4cc6ed438bd992ac67e99e757764aaf91fe42c802309834937f85386273345',
  confirmation: '2b8a125befb1c0f260a6aeade60657e64cef34dbd7a93905d9ed385c3503ea45',
} as const;

/** A renewal uses its own exchange on the same profile. */
const renewal = {
  command: Recorded.RenewToken,
  event: 'connection.refresh_started',
  saved: 'connection.refreshed',
  purpose: 'refresh',
  attempt: '9286b8c5b87b938bf7006bbb39260472fd16ef09a98bec2aab7d7fc015b700bf',
  claim: 'd6cb8c800b353905561c54ba6c2bf902898cc73d8760bda23fc7ab81c78f2f85',
  confirmation: '6d1786b72bf015d9a0d0f7e64b56a0fe7b142d7aeb4a509cf79c8c7025f8fdea',
} as const;

/** Recreate the original event metadata without a store or an upstream token. */
function change(
  sequence: number, type: string, data: StoredEvent['event']['data'], id: string, commandId = id,
): StoredEvent
{
  const event = { silo, subject, source, time, id, commandId, principal, type, data, correlation: {} };
  return { sequence, event };
}

/** Keep the identity and endpoint fixed when the credential expires. */
function savedAccount(generation: number, expectedSequence: number, operationId: string)
{
  const expiresAt = timeMs + initialTokenLifetimeMs + (generation - 1) * renewalExtensionMs;
  const account = { issuer: 'https://issuer.example.test/', subject: userId, scopes, expiresAt };
  const activation = {
    connectionId,
    ownerKind: owner,
    purpose: owner,
    generation,
    uid: identity.uid,
    resourceVersion: identity.resourceVersion,
    endpointDigest: 'e'.repeat(64),
    operationId,
    changedBy: userId,
    expectedSequence,
    appendUntil,
    reason: Recorded.Confirmation,
    configurationDigest,
    account,
  };
  return { userId, serverId, profile, secretRef: identity.secretRef, activation };
}

/** Link the first activation to the claim recorded for the consent request. */
function signedIn(operationId: string = consent.confirmation)
{
  const attemptId = consent.attempt;
  const attempt = {
    ...fields, ...identity, attemptId, attemptDigest: 'a'.repeat(64), stateDigest: 'b'.repeat(64),
    expectedSequence: 0, appendUntil,
  };
  const claim = {
    ...fields, ...identity, attemptId, workerId, purpose: consent.purpose,
    expectedSequence: 1, appendUntil,
  };
  const start = change(1, consent.event, attempt, attemptId, consent.command);
  const exchange = change(2, Recorded.ExchangeClaimed, claim, consent.claim);
  const saved = savedAccount(1, 2, operationId);
  const result = change(3, consent.saved, saved, operationId, consent.command);
  return [start, exchange, result];
}

/** Replay a later renewal without modifying the original consent evidence. */
function renewed(operationId: string = renewal.confirmation)
{
  const attemptId = renewal.attempt;
  const attempt = {
    ...fields, attemptId, configurationDigest, generation: 1, expectedSequence: 3, scopes,
  };
  const claim = {
    ...fields, ...identity, attemptId, workerId, purpose: renewal.purpose,
    expectedSequence: 4, appendUntil,
  };
  const start = change(4, renewal.event, attempt, attemptId, renewal.command);
  const exchange = change(5, Recorded.ExchangeClaimed, claim, renewal.claim);
  const saved = savedAccount(2, 5, operationId);
  const result = change(6, renewal.saved, saved, operationId, renewal.command);
  return [...signedIn(), start, exchange, result];
}

it('accepts the original consent confirmation only for its own claim', function signIn()
{
  const accepted = foldConnection(signedIn());
  const rejected = foldConnection(signedIn(renewal.confirmation));
  assert.equal(accepted.data?.activation.operationId, consent.confirmation);
  assert.equal(accepted.lastGeneration, 1);
  assert.equal(rejected.data, undefined);
});

it('requires a new confirmation even when renewing the same account', function refresh()
{
  const accepted = foldConnection(renewed());
  const rejected = foldConnection(renewed(consent.confirmation));
  assert.equal(accepted.data?.activation.operationId, renewal.confirmation);
  assert.equal(accepted.lastGeneration, 2);
  assert.equal(rejected.data, undefined);
});
