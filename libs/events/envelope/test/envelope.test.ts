/** @file Exercise envelope metadata with a small payload owned by the test. */
import { assert, describe, it } from 'vitest';
import { z } from 'zod';

import {
  correlationIdsSchema, eventEnvelopeSchema, isModelsWorker, principalSchema,
} from '../src/envelope.ts';

const greeting = z.strictObject({ hello: z.string() });
const greetingEnvelope = eventEnvelopeSchema(greeting);
const human = 'human';
const system = 'system';

function checkEventEnvelope()
{
  const memberJoined = 'member.joined';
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

  function checksReceiptWindow()
  {
    const digest = 'b'.repeat(64);
    function receipt(_entry: undefined, index: number)
    {
      return { sequence: index + 1, digest };
    }

    const precedingWindow = { length: 63 };
    const preceding = Array.from(precedingWindow, receipt);
    const report = { sequence: 64, digest, computerId: 'laptop', preceding };
    const input = { ...validEnvelope, report };
    const accepted = greetingEnvelope.safeParse(input);
    assert.isTrue(accepted.success);

    const repeated = { ...report, sequence: 63 };
    const duplicate = { ...validEnvelope, report: repeated };
    const invalid = greetingEnvelope.safeParse(duplicate);
    assert.isFalse(invalid.success);
  }
  it('accepts 63 earlier receipts only when they precede this report', checksReceiptWindow);
}

describe('eventEnvelopeSchema', checkEventEnvelope);


function checksCorrelationReferences()
{
  const longest = 'a'.repeat(300);
  const tooLong = longest + 'z';
  for (const request of ['task:agent.run_1-2', longest])
  {
    const fields = { request };
    const accepted = correlationIdsSchema.parse(fields);
    assert.deepEqual(accepted, fields);
  }
  for (const request of ['', 'task/1', 'two words', tooLong])
  {
    const fields = { request };
    const rejected = correlationIdsSchema.safeParse(fields);
    assert.isFalse(rejected.success);
  }
}
it('keeps the request reference alphabet and 300-character limit', checksCorrelationReferences);

function checksPrincipalChoices()
{
  const expected = ['human', 'agent', 'system'];
  const choices = principalSchema.shape.kind.enum;
  const keys = Object.keys(choices);
  const values = Object.values(choices);
  assert.deepEqual(keys, expected);
  assert.deepEqual(values, expected);
}
it('keeps the lower-case key used by existing event writers', checksPrincipalChoices);

function checksModelsWorker()
{
  const source = 'models';
  const worker = { id: source, kind: system } as const;
  const otherWorker = { id: 'opencrane-ops', kind: system } as const;
  const member = { id: source, kind: human } as const;
  const records = [
    { source, principal: worker, expected: true },
    { source: 'opencrane-server', principal: worker, expected: false },
    { source, principal: otherWorker, expected: false },
    { source, principal: member, expected: false },
    { source, principal: undefined, expected: false },
  ];
  for (const record of records)
  {
    const recognised = isModelsWorker(record);
    assert.strictEqual(recognised, record.expected);
  }
}
it('requires the Models source, system role and worker identity together', checksModelsWorker);
