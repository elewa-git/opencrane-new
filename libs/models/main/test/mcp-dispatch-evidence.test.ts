import { expect, it } from 'vitest';
import { remoteEvidence } from '../src/mcp-dispatch-request.ts';

/** Distinguish a refusal before the send from an unconfirmed response after the send. */
function recordsRemoteOutcome()
{
  expect(remoteEvidence('not_dispatched')).toBe('adapter_dispatch_refused');
  expect(remoteEvidence('responded')).toBe('adapter_response_received');
  expect(remoteEvidence('outcome_unknown')).toBe('adapter_transport_uncertain');
}

it('matches the remote call outcome to the evidence saved with the dispatch', recordsRemoteOutcome);
