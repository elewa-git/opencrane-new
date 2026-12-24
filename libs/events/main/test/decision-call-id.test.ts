import { expect, it } from 'vitest';
import { decisionRecordedDataSchema } from '../src/decision-recorded.ts';

const decision = { requestId: 'request', route: 'mcp', outcome: 'deny',
  reason: 'request_refused', contextDigest: 'a'.repeat(64) };
const unsafeCallIds = ['call\u0000', 'call\u202e'];

function refusesUnsafeCallId(callId: string) {
  const data = { ...decision, callId };
  expect(decisionRecordedDataSchema.safeParse(data).success).toBe(false);
}
it.each(unsafeCallIds)('refuses unsafe call id %j before storing a decision', refusesUnsafeCallId);

const supportedCallIds = [undefined, 'call_1', 'c'.repeat(200)];

function acceptsSupportedCallId(callId: string | undefined) {
  const data = { ...decision, callId };
  expect(decisionRecordedDataSchema.safeParse(data).success).toBe(true);
}
it.each(supportedCallIds)('accepts a safe call id or an older decision without one: %j',
  acceptsSupportedCallId);

const savedRoutes = ['model', 'mcp', 'egress'];
const savedOutcomes = ['allow', 'ask', 'deny'];

function readsSavedDecisions(route: string)
{
  for (const outcome of savedOutcomes)
  {
    const record = { ...decision, route, outcome };
    const saved = decisionRecordedDataSchema.parse(record);
    const result = expect(saved);
    result.toEqual(record);
  }
}

function rejectsUnsupportedValues()
{
  const invalidRoute = { ...decision, route: 'personal' };
  const invalidOutcome = { ...decision, outcome: 'accepted' };
  for (const value of [invalidRoute, invalidOutcome])
  {
    const parsed = decisionRecordedDataSchema.safeParse(value);
    const result = expect(parsed.success);
    result.toBe(false);
  }
}

it.each(savedRoutes)('reads all three previously saved outcomes for %s', readsSavedDecisions);
it('rejects unsupported routes and outcomes', rejectsUnsupportedValues);
