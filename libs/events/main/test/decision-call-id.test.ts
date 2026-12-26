/** @file Check call identifiers and saved decisions with independent wire examples. */
import { expect, it } from 'vitest';
import { decisionRecordedDataSchema } from '../src/decision-recorded.ts';

const denied = 'deny';
const refusalCode = 'request_refused';
const decision = {
  requestId: 'request',
  route: 'mcp',
  outcome: denied,
  reason: refusalCode,
  contextDigest: 'a'.repeat(64),
};
const unsafeCallIds = ['call\u0000', 'call\u202e'];

function refusesUnsafeCallId(callId: string)
{
  const data = { ...decision, callId };
  const parsed = decisionRecordedDataSchema.safeParse(data);
  const accepted = expect(parsed.success);
  accepted.toBe(false);
}
it.each(unsafeCallIds)('refuses unsafe call id %j before storing a decision', refusesUnsafeCallId);

const supportedCallIds = [undefined, 'call_1', 'c'.repeat(200)];

function acceptsSupportedCallId(callId: string | undefined)
{
  const data = { ...decision, callId };
  const parsed = decisionRecordedDataSchema.safeParse(data);
  const accepted = expect(parsed.success);
  accepted.toBe(true);
}
it.each(supportedCallIds)('accepts a safe call id or an older decision without one: %j',
  acceptsSupportedCallId);

const savedRoutes = ['model', 'mcp', 'egress'];
const savedOutcomes = ['allow', 'ask', denied];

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
  const unsupportedReply = 'accepted';
  const invalidOutcome = { ...decision, outcome: unsupportedReply };
  for (const value of [invalidRoute, invalidOutcome])
  {
    const parsed = decisionRecordedDataSchema.safeParse(value);
    const result = expect(parsed.success);
    result.toBe(false);
  }
}

it.each(savedRoutes)('reads all three previously saved outcomes for %s', readsSavedDecisions);
it('rejects unsupported routes and outcomes', rejectsUnsupportedValues);
