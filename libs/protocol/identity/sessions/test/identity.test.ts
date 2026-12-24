import { expect, it } from 'vitest';
import {
  sessionIdentitySchema, sessionStatusSchema, SiloClaimReason, siloClaimReplySchema,
  SiloClaimStatus,
} from '../src/identity.ts';

function distinguishSessionReplies()
{
  const minimal = { authenticated: true };
  const identity = { ...minimal, user: { name: 'First owner' } };
  const response = { ...identity, extra: 'discarded' };
  expect(sessionStatusSchema.parse(minimal)).toEqual(minimal);
  expect(sessionStatusSchema.parse(response)).toEqual(minimal);
  expect(sessionIdentitySchema.parse(response)).toEqual(identity);
  expect(sessionIdentitySchema.safeParse(minimal).success).toBe(false);
  const wrongName = { authenticated: true, user: { name: 3 } };
  expect(sessionStatusSchema.parse(wrongName)).toEqual(minimal);
  expect(sessionIdentitySchema.safeParse(wrongName).success).toBe(false);
}

function checkSignOutAndMalformedReplies()
{
  const signedOut = { authenticated: false, user: null };
  expect(sessionStatusSchema.parse(signedOut)).toEqual({ authenticated: false });
  expect(sessionIdentitySchema.parse(signedOut)).toEqual(signedOut);
  const unknown = { authenticated: 'yes', user: null };
  for (const body of [null, [], 'true', 1, true, {}, unknown]) {
    expect(sessionStatusSchema.safeParse(body).success).toBe(false);
    expect(sessionIdentitySchema.safeParse(body).success).toBe(false);
  }
}

function checkSiloClaim()
{
  const refused = { status: 'refused', reason: 'expired' };
  expect(siloClaimReplySchema.parse(refused)).toEqual(refused);
  expect(siloClaimReplySchema.parse({ status: 'claimed' })).toEqual({ status: 'claimed' });
  expect(siloClaimReplySchema.parse({ status: 'unavailable' })).toEqual({ status: 'unavailable' });
  const invalid = { status: 'claimed', reason: null };
  expect(siloClaimReplySchema.safeParse(invalid).success).toBe(false);
  expect(siloClaimReplySchema.safeParse({ status: 'saved' }).success).toBe(false);
}

function checkFirstOwnerVocabulary()
{
  const statuses = ['claimed', 'refused', 'unavailable'];
  const reasons = [
    'token_used', 'owner_exists', 'members_exist', 'token_expired', 'wrong_token',
    'wrong_organisation', 'concurrent_claim', 'rate_limited', 'no_session',
    'wrong_origin', 'invalid_request',
  ];
  expect(Object.values(SiloClaimStatus)).toEqual(statuses);
  expect(Object.values(SiloClaimReason)).toEqual(reasons);
  expect(siloClaimReplySchema.shape.status.options).toEqual(statuses);
  const newerServer = { status: 'refused', reason: 'new_server_reason' };
  expect(siloClaimReplySchema.parse(newerServer)).toEqual(newerServer);
}

it('shares the first-owner vocabulary and accepts new refusal reasons', checkFirstOwnerVocabulary);
it('requires a user field only for callers reading a display name', distinguishSessionReplies);
it('keeps signed-out replies distinct from unreadable sessions', checkSignOutAndMalformedReplies);
it('accepts only recognised first-owner results and optional text reasons', checkSiloClaim);
