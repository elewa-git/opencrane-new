/** @file Check the exact evidence Gateway can supply before Budget determines a charge. */
import assert from 'node:assert/strict';

import { it } from 'vitest';

import { gatewayUsageReport } from '../src/gateway-usage.ts';

const id = '00000000-0000-4000-8000-000000000001';
const usage = { id, inputTokens: 1000, outputTokens: 12 };
const samples = {
  Missing: 'missing_usage',
  Lost: 'transport_failure',
  Failed: 'error',
  LostComputer: 'computer_lost',
  Denied: 'dispatch_denied',
  Response: 'responded',
} as const;

/** Accept the existing local reports, including the two optional cached token counts. */
function acceptsReport()
{
  const reports = [
    usage,
    { ...usage, cachedInputTokens: 25, cacheWriteTokens: 3 },
    { ...usage, cachedInputTokens: 0 },
    { ...usage, cacheWriteTokens: 0 },
    { id, outcome: samples.Failed },
    { id, uncertainReason: samples.Missing },
    { id, uncertainReason: samples.Lost },
  ];
  for (const report of reports)
    assert.deepEqual(gatewayUsageReport.parse(report), report);
}

/** Reject amounts, injected pricing, approval claims and evidence for a different operation. */
function rejectsAuthority()
{
  const reports = [
    { ...usage, costCents: 0 }, { ...usage, settledCents: 1 },
    { ...usage, priceTableId: 'cheaper' }, { ...usage, model: 'other' },
    { ...usage, permitId: 'another' }, { ...usage, approved: true },
    { ...usage, outcome: samples.Failed },
    { id, outcome: samples.Failed, costCents: 0 },
    { id, uncertainReason: samples.Missing, amountCents: 1 },
    { id, uncertainReason: samples.LostComputer },
    { id, reason: samples.Denied, outcome: samples.Failed },
    { id, toolOutcome: samples.Response }, { eventId: id, permitId: id },
  ];
  for (const report of reports)
  {
    const checked = gatewayUsageReport.safeParse(report);
    assert.equal(checked.success, false);
  }
}

/** A permit must be an existing UUID shape and counts must be non-negative safe integers. */
function rejectsMalformedReports()
{
  const inputs = [
    { ...usage, id: 'permit' }, { ...usage, inputTokens: -1 },
    { ...usage, outputTokens: 1.5 }, { ...usage, cachedInputTokens: '12' },
    { ...usage, cacheWriteTokens: Number.MAX_SAFE_INTEGER + 1 },
    { id, inputTokens: 1 }, { id, outputTokens: 2 }, { id },
  ];
  for (const report of inputs)
  {
    const checked = gatewayUsageReport.safeParse(report);
    assert.equal(checked.success, false);
  }
}

it('accepts exactly the evidence the existing usage reader recognises', acceptsReport);
it('refuses prices, charges, extra claims and unrelated reports', rejectsAuthority);
it('refuses malformed identifiers and invalid token counts', rejectsMalformedReports);
