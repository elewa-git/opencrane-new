import { expect, expectTypeOf, it } from 'vitest';
import {
  addonDecisionInputSchema as eventDecision,
  addonRequestInputSchema as eventRequest,
} from '@opencrane/events/addon-requests';
import {
  addonDecisionInputSchema,
  addonRequestInputSchema,
  addonRequestResultSchema,
  addonRequestsSchema,
} from '../src/addon-requests.ts';
import type {
  AddonDecisionInput,
  AddonRequestInput,
  AddonRequestRow,
} from '../src/addon-requests.types.ts';

/** Check the trimmed command fields that Server sends to Tools. */
function checksCommandOutputs()
{
  expect(addonRequestInputSchema).toBe(eventRequest);
  expect(addonDecisionInputSchema).toBe(eventDecision);
  const input = {
    requestId: '00000000-0000-4000-8000-000000000001',
    name: ' Calendar ',
    purpose: ' Plan the week ',
  };
  const request = addonRequestInputSchema.parse(input);
  expectTypeOf(request).toEqualTypeOf<AddonRequestInput>();
  expect(request).toEqual({ ...input, name: 'Calendar', purpose: 'Plan the week' });
  const decision = { outcome: 'declined', reason: ' Use the existing calendar ' };
  const reply = addonDecisionInputSchema.parse(decision);
  expectTypeOf(reply).toEqualTypeOf<AddonDecisionInput>();
  expect(reply).toEqual({ outcome: 'declined', reason: 'Use the existing calendar' });

  const row = {
    ...input,
    requestedBy: 'alice',
    requesterName: 'Alice',
    requestedAt: '2026-06-01T12:00:00.000Z',
    decision,
  };
  const page = { rows: [row], tools: [] };
  const parsed = addonRequestsSchema.parse(page);
  expectTypeOf(parsed.rows).toEqualTypeOf<AddonRequestRow[]>();
  expect(parsed.rows).toEqual([{ ...row, ...request, decision: reply }]);
}

it('shares the event checks and returns the checked request and decision', checksCommandOutputs);

/** A command reply can identify an outcome without reporting private failure details. */
function checksPublicResults()
{
  const statuses = ['appended', 'conflict', 'rejected', 'unavailable', 'unreviewed_tool'];
  for (const status of statuses)
  {
    const result = { status };
    expect(addonRequestResultSchema.parse(result)).toEqual(result);
  }

  const refused = { status: 'refused', reason: 'admin_required' };
  expect(addonRequestResultSchema.parse(refused)).toEqual(refused);
  const refusedWithoutReason = { status: 'refused' };
  const privateReason = { status: 'refused', reason: 'internal_note' };
  const privateCause = { status: 'unavailable', cause: 'internal details' };
  const unexpectedSequence = { status: 'appended', sequence: 1 };
  for (const invalid of [refusedWithoutReason, privateReason, privateCause, unexpectedSequence])
    expect(addonRequestResultSchema.safeParse(invalid).success).toBe(false);
}

it('accepts only public outcomes and recognised refusals', checksPublicResults);
