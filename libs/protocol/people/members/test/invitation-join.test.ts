import { expect, it } from 'vitest';
import { sessionStatusSchema } from '@opencrane/protocol-identity-sessions';
import { invitationJoinReceiptSchema, invitationJoinReplySchema } from '../src/members.ts';

function checkSession() {
  const identity = { authenticated: true, name: 'Private' };
  expect(sessionStatusSchema.parse(identity)).toEqual({ authenticated: true });
  expect(sessionStatusSchema.safeParse({ authenticated: 'yes' }).success).toBe(false);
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

function _checkMemberReceipt()
{
  const joined = { status: 'joined', memberId: 'person' };
  const reply = { ...joined, sequence: 3, extra: 'private' };
  expect(invitationJoinReceiptSchema.parse(reply)).toEqual(joined);
  const existing = { ...joined, status: 'already_joined' };
  expect(invitationJoinReceiptSchema.parse(existing)).toEqual(existing);
  for (const memberId of [undefined, null, 42, '', 'not/an/id'])
  {
    const invalid = { ...joined, memberId };
    expect(invitationJoinReceiptSchema.safeParse(invalid).success).toBe(false);
  }
  for (const status of ['refused', 'unavailable', 'unknown'])
  {
    const invalid = { ...joined, status };
    expect(invitationJoinReceiptSchema.safeParse(invalid).success).toBe(false);
  }
}

it('requires a recorded member for a join receipt', _checkMemberReceipt);
it('uses the sign-in flag without copying private identity details', checkSession);
it.each(['joined', 'already_joined', 'refused', 'unavailable'])(
  'accepts the recorded invitation result %s', acceptResult);
it('keeps a refusal reason and rejects invalid results', checkRefusal);
