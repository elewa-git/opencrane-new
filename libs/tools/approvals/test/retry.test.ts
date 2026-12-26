/** @file Check the recorded retry request and the evidence that the tool was never called. */
import { expect, it } from 'vitest';

import type { OriginalCallStatus } from '@opencrane/protocol-tools-call-status/types';

import { provedUnsent } from '../src/original-call-status.ts';
import { isSavedRetry } from '../src/waiting.ts';

const unsent = 'not_dispatched';
const outcomes = [unsent, 'responded', 'outcome_unknown', undefined] as const;
const evidenceKinds = [
  'connection_refused', 'adapter_dispatch_refused', 'dispatch_refused',
  'response_received', 'adapter_response_received', 'transport_uncertain',
  'adapter_transport_uncertain', undefined,
] as const;
const permit = { requestId: 'attempt', usedAt: '2026-11-19T14:03:05Z' };

const retry = 'approval.retry_requested';
const approval = 'approval.decided';
const server = 'opencrane-server';
const models = 'models';
const approved = 'approved';
const denied = 'denied';
const request = { type: retry, source: server };

function checksProof()
{
  const accepted: OriginalCallStatus['attempts'] = [];
  for (const outcome of outcomes) {
    for (const evidence of evidenceKinds) {
      const attempt: OriginalCallStatus['attempts'][number] = { ...permit, outcome, evidence };
      if (provedUnsent(attempt))
        accepted.push(attempt);
    }
  }
  const proof = expect(accepted);
  proof.toEqual([
    { ...permit, outcome: unsent, evidence: 'connection_refused' },
    { ...permit, outcome: unsent, evidence: 'adapter_dispatch_refused' },
  ]);
}

function rejectsMissingAttempt()
{
  const missing = provedUnsent(undefined);
  const unusedEvidence = provedUnsent(permit);
  const first = expect(missing);
  first.toBe(false);
  const second = expect(unusedEvidence);
  second.toBe(false);
}

it('accepts only evidence that excludes a repeat call to the tool', checksProof);
it('requires a recorded refusal even when a permit was used', rejectsMissingAttempt);

function acceptsServerRetry()
{
  const result = isSavedRetry(request, approved);
  const saved = expect(result);
  saved.toBe(true);
}

function rejectsOtherRecords()
{
  const otherWriter = { type: retry, source: models };
  const earlierDecision = { type: approval, source: server };
  const cases = [undefined, otherWriter, earlierDecision];
  for (const last of cases)
  {
    const result = isSavedRetry(last, approved);
    const saved = expect(result);
    saved.toBe(false);
  }
}

function rejectsDeniedRequest()
{
  const result = isSavedRetry(request, denied);
  const saved = expect(result);
  saved.toBe(false);
}

it('recognises an approved retry recorded by Server', acceptsServerRetry);
it('requires the latest record to be a request from Server', rejectsOtherRecords);
it('refuses a retry when the current approval is denied', rejectsDeniedRequest);
