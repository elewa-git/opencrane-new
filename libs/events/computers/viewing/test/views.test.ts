/** @file Keep a refused request distinct from the end of an authorised session. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import {
  computerViewDataSchema,
  computerViewRefusedDataSchema,
  computerViewStoppedDataSchema,
} from '../src/views.ts';

const session = {
  sessionId: 'session_3',
  conversationId: 'conv_4',
  computerId: 'machine_8',
  assistantId: 'assistant_5',
  memberId: 'member_2',
  generation: 3,
  expiresAt: '2026-09-04T10:05:00+02:00',
};
const stopped = 'access_changed';
const denied = 'admission';
const refusal = { attemptId: 'attempt_2', reason: denied };

function checksSession()
{
  assert.deepEqual(computerViewDataSchema.parse(session), session);
  const invalid = [
    { ...session, generation: 0 },
    { ...session, generation: 1.5 },
    { ...session, expiresAt: '2026-09-04T10:05:00' },
    { ...session, conversationId: '' },
    { ...session, reason: stopped },
  ];
  for (const record of invalid)
  {
    const result = computerViewDataSchema.safeParse(record);
    assert.equal(result.success, false);
  }
}

function checksStop()
{
  const record = { ...session, reason: stopped };
  assert.deepEqual(computerViewStoppedDataSchema.parse(record), record);
  const invalid = { ...session, reason: denied };
  const result = computerViewStoppedDataSchema.safeParse(invalid);
  assert.equal(result.success, false);
}

function checksRefusal()
{
  assert.deepEqual(computerViewRefusedDataSchema.parse(refusal), refusal);
  const linked = { ...refusal, conversationId: session.conversationId };
  assert.deepEqual(computerViewRefusedDataSchema.parse(linked), linked);
  const invalid = [
    { ...refusal, sessionId: session.sessionId },
    { ...refusal, reason: stopped },
  ];
  for (const record of invalid)
  {
    const result = computerViewRefusedDataSchema.safeParse(record);
    assert.equal(result.success, false);
  }
}

it('binds a view to a positive Computer generation and a zoned expiry', checksSession);
it('requires the original view and a stop reason when access ends', checksStop);
it('allows a refusal before the conversation is known', checksRefusal);
