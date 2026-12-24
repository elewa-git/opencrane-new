/** @file Check which observations each transport can contribute to a saved tool call. */
import { assert, it } from 'vitest';

import { remoteEvidence } from '../src/mcp-dispatch-request.ts';
import { toolObservationSchema } from '../src/tool-dispatch.ts';

/** Distinguish a refusal before the send from an unconfirmed response after the send. */
function recordsRemoteOutcome()
{
  assert.equal(remoteEvidence('not_dispatched'), 'adapter_dispatch_refused');
  assert.equal(remoteEvidence('responded'), 'adapter_response_received');
  assert.equal(remoteEvidence('outcome_unknown'), 'adapter_transport_uncertain');
}

/** Keep the gateway log from substituting for an adapter's own observation. */
function checksGatewayEvidence()
{
  const entry = {
    id: '00000000-0000-4000-8000-000000000001',
    toolOutcome: 'responded',
    observedAt: '2026-01-01T00:00:00Z',
    durationMs: 1,
  };
  const allowed = [
    'connection_refused', 'dispatch_refused', 'response_received', 'transport_uncertain',
  ];
  const rejected = [
    'adapter_response_received', 'adapter_dispatch_refused', 'adapter_transport_uncertain', 'other',
  ];
  for (const evidence of allowed)
  {
    const observation = { ...entry, evidence };
    assert.isTrue(toolObservationSchema.safeParse(observation).success);
  }
  for (const evidence of rejected)
  {
    const observation = { ...entry, evidence };
    assert.isFalse(toolObservationSchema.safeParse(observation).success);
  }
}

it('matches the remote call outcome to the evidence saved with the dispatch', recordsRemoteOutcome);
it('accepts only gateway observations from gateway logs', checksGatewayEvidence);
