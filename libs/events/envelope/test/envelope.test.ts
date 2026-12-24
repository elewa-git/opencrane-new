/** @file Exercise envelope metadata with a small payload owned by the test. */
import { assert, describe, it } from 'vitest';
import { z } from 'zod';

import { eventEnvelopeSchema } from '../src/envelope.ts';

const greeting = z.strictObject({ hello: z.string() });
const greetingEnvelope = eventEnvelopeSchema(greeting);

function checkEventEnvelope()
{
  const memberJoined = 'member.joined';
  const human = 'human';
  const validEnvelope = {
    id: 'evt_1',
    type: memberJoined,
    source: 'opencrane-server',
    time: '2026-09-30T10:00:00.000Z',
    subject: 'member-alice',
    silo: 'acme',
    principal: { id: 'alice', kind: human },
    correlation: { conversation: 'conv_1' },
    data: { hello: 'world' },
  };

  function acceptsEnvelope()
  {
    const result = greetingEnvelope.safeParse(validEnvelope);
    assert.isTrue(result.success);
  }
  it('accepts a fully-formed envelope', acceptsEnvelope);

  function defaultsCorrelation()
  {
    const { correlation: _correlation, ...withoutCorrelation } = validEnvelope;
    const result = greetingEnvelope.parse(withoutCorrelation);
    assert.deepEqual(result.correlation, {});
  }
  it('defaults correlation ids to an empty object when omitted', defaultsCorrelation);

  function allowsTimer()
  {
    const { principal: _principal, ...withoutPrincipal } = validEnvelope;
    const result = greetingEnvelope.safeParse(withoutPrincipal);
    assert.isTrue(result.success);
  }
  it('allows an event with no principal (e.g. a timer firing)', allowsTimer);

  function requiresSilo()
  {
    const { silo: _silo, ...withoutSilo } = validEnvelope;
    const result = greetingEnvelope.safeParse(withoutSilo);
    assert.isFalse(result.success);
  }
  it('rejects a missing required field', requiresSilo);

  function requiresTimestamp()
  {
    const invalid = { ...validEnvelope, time: 'not-a-date' };
    const result = greetingEnvelope.safeParse(invalid);
    assert.isFalse(result.success);
  }
  it('rejects an invalid timestamp', requiresTimestamp);

  function refusesExtraField()
  {
    const invalid = { ...validEnvelope, extra: 'nope' };
    const result = greetingEnvelope.safeParse(invalid);
    assert.isFalse(result.success);
  }
  it('rejects an unknown top-level field (the envelope is strict)', refusesExtraField);

  function checksPayload()
  {
    const payload = z.strictObject({ count: z.number() });
    const typed = eventEnvelopeSchema(payload);
    const valid = { ...validEnvelope, data: { count: 1 } };
    assert.isTrue(typed.safeParse(valid).success);
    const invalid = { ...validEnvelope, data: { count: 'one' } };
    assert.isFalse(typed.safeParse(invalid).success);
  }
  it('checks data against the schema it was built with', checksPayload);
}

describe('eventEnvelopeSchema', checkEventEnvelope);
