/** @file Prove which combinations of recorded outcome and evidence allow a retry. */
import { expect, it } from 'vitest';

import type { OriginalCallStatus } from '@opencrane/protocol-tools-call-status/types';

import { provedUnsent } from '../src/original-call-status.ts';

const unsent = 'not_dispatched';
const outcomes = [unsent, 'responded', 'outcome_unknown', undefined] as const;
const evidenceKinds = [
  'connection_refused', 'adapter_dispatch_refused', 'dispatch_refused',
  'response_received', 'adapter_response_received', 'transport_uncertain',
  'adapter_transport_uncertain', undefined,
] as const;
const permit = { requestId: 'attempt', usedAt: '2026-11-19T14:03:05Z' };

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
