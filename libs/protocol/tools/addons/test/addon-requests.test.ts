/** @file Verify the paths and checked messages shared by Web and Server for add-on requests. */
import { assert, expectTypeOf, it } from 'vitest';
import {
  addonDecisionInputSchema as eventDecision,
  addonRequestInputSchema as eventRequest,
} from '@opencrane/events-tools-requests';
import {
  addonReview,
  addonSubmission,
  addonRequestResultSchema,
  addonRequestsSchema,
} from '../src/addon-requests.ts';
import type {
  AddonDecisionInput,
  AddonRequestInput,
  AddonRequestRow,
} from '../src/addon-requests.types.ts';

// Spell out the values independently of both the event and HTTP contracts.
const reply = {
  saved: 'appended',
  changed: 'conflict',
  rejected: 'rejected',
  unavailable: 'unavailable',
  unreviewed: 'unreviewed_tool',
  refused: 'refused',
  adminRequired: 'admin_required',
  internalNote: 'internal_note',
} as const;
const decline = {
  declined: 'declined',
  submittedText: ' Use the existing calendar ',
  savedText: 'Use the existing calendar',
} as const;

/** Keep the member list and admin review URLs compatible with installed clients. */
function checksRoutes()
{
  assert.strictEqual(addonSubmission.path, '/api/my/addon-requests');
  assert.strictEqual(addonReview.queue, '/api/org/addon-requests');
  assert.strictEqual(addonReview.route, '/api/org/addon-requests/:requestId/decision');
  const address = addonReview.path('a/b?c');
  assert.strictEqual(address, '/api/org/addon-requests/a%2Fb%3Fc/decision');
}

it('keeps the two audiences separate and encodes a request ID as one segment', checksRoutes);

/** Check the trimmed command fields that Server sends to Tools. */
function checksCommandOutputs()
{
  assert.strictEqual(addonSubmission.input, eventRequest);
  assert.strictEqual(addonReview.input, eventDecision);
  const input = {
    requestId: '00000000-0000-4000-8000-000000000001',
    name: ' Calendar ',
    purpose: ' Plan the week ',
  };
  const request = addonSubmission.input.parse(input);
  const requestType = expectTypeOf(request);
  requestType.toEqualTypeOf<AddonRequestInput>();
  assert.deepEqual(request, { ...input, name: 'Calendar', purpose: 'Plan the week' });
  const decision = { outcome: decline.declined, reason: decline.submittedText };
  const checked = addonReview.input.parse(decision);
  const decisionType = expectTypeOf(checked);
  decisionType.toEqualTypeOf<AddonDecisionInput>();
  assert.deepEqual(checked, { outcome: decline.declined, reason: decline.savedText });

  const row = {
    ...input,
    requestedBy: 'alice',
    requesterName: 'Alice',
    requestedAt: '2026-06-01T12:00:00.000Z',
    decision,
  };
  const page = { rows: [row], tools: [] };
  const parsed = addonRequestsSchema.parse(page);
  const rowTypes = expectTypeOf(parsed.rows);
  rowTypes.toEqualTypeOf<AddonRequestRow[]>();
  assert.deepEqual(parsed.rows, [{ ...row, ...request, decision: checked }]);
}

it('shares the event checks and returns the checked request and decision', checksCommandOutputs);

/** A command reply can identify an outcome without reporting private failure details. */
function checksPublicResults()
{
  const statuses = [reply.saved, reply.changed, reply.rejected, reply.unavailable, reply.unreviewed];
  for (const status of statuses)
  {
    const result = { status };
    assert.deepEqual(addonRequestResultSchema.parse(result), result);
  }

  const refused = { status: reply.refused, reason: reply.adminRequired };
  assert.deepEqual(addonRequestResultSchema.parse(refused), refused);
  const refusedWithoutReason = { status: reply.refused };
  const privateReason = { status: reply.refused, reason: reply.internalNote };
  const privateCause = { status: reply.unavailable, cause: 'internal details' };
  const unexpectedSequence = { status: reply.saved, sequence: 1 };
  for (const invalid of [refusedWithoutReason, privateReason, privateCause, unexpectedSequence])
    assert.isFalse(addonRequestResultSchema.safeParse(invalid).success);
}

it('accepts only public outcomes and recognised refusals', checksPublicResults);

/** Keep the complete list of public refusal reasons compatible with installed clients. */
function checkRefusals(): void
{
  const reasons = [
    'no_session', 'wrong_silo', 'wrong_origin', reply.adminRequired, 'access_required', 'invalid_input',
  ] as const;
  for (const reason of reasons)
  {
    const refused = { status: reply.refused, reason };
    assert.deepEqual(addonRequestResultSchema.parse(refused), refused);
    const privateDetails = { ...refused, cause: 'internal details' };
    assert.isFalse(addonRequestResultSchema.safeParse(privateDetails).success);
  }
}

it('keeps the six public refusal reasons separate from private details', checkRefusals);
