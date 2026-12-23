import { expect, it } from 'vitest';
import { invitationSessionSchema, invitationJoinReplySchema } from '../src/index.ts';

function checkSession() {
  const identity = { authenticated: true, name: 'Private' };
  expect(invitationSessionSchema.parse(identity)).toEqual({ authenticated: true });
  expect(invitationSessionSchema.safeParse({ authenticated: 'yes' }).success).toBe(false);
}

function acceptResult(status: string) {
  expect(invitationJoinReplySchema.parse({ status })).toEqual({ status });
}

function checkRefusal() {
  const refusal = { status: 'refused', reason: 'sign_in_again' };
  expect(invitationJoinReplySchema.parse(refusal)).toEqual(refusal);
  const malformed = { ...refusal, reason: 403 };
  expect(invitationJoinReplySchema.safeParse(malformed).success).toBe(false);
  expect(invitationJoinReplySchema.safeParse({ status: 'accepted' }).success).toBe(false);
}

it('uses the sign-in flag without copying private identity details', checkSession);
it.each(['joined', 'already_joined', 'refused', 'unavailable'])(
  'accepts the recorded invitation result %s', acceptResult);
it('keeps a refusal reason and rejects invalid results', checkRefusal);
