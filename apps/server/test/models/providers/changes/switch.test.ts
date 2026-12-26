/** @file Check that managed calls start only after a tested connection has settled. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';

import {
  budgetCallDispatchAdmittedDataSchema,
} from '@opencrane/events-budgets-records/reservations';
import { event } from '@opencrane/event-store/testing';
import { providers } from '@opencrane/projections/providers';
import { providerDrainStatusSchema } from '@opencrane/protocol-models-chat-default';

import { AccessRole, WorkStatus, HttpMethod } from '../../../conversations/examples.ts';
import {
  ProviderEvent, ProviderExample, BindingExample,
} from '../examples.ts';
import {
  nats, runner, actor, reopenProviderServer, useProviderServices,
} from '../../../support/models/providers/installation.ts';
import {
  request, verificationInput, preparesVerificationProvider, received,
} from '../../../support/models/providers/requests.ts';
import { upstreamReplies } from '../../../support/models/providers/upstream.ts';
import {
  confirmCreation, confirmKeySave, confirmPaidTest,
} from '../../../support/models/providers/primary.ts';
import { VerificationExample } from '../../../support/models/providers/examples.ts';

useProviderServices();

/** Prepare a paid and verified connection with an explicit default model. */
async function prepareRealSwitchOn()
{
  await confirmCreation();
  await confirmKeySave();
  const reachability = verificationInput('switch-reachability', ProviderExample.Reachability);
  const reached = await request(HttpMethod.Write, '/api/org/providers/primary/verify', reachability);
  assert.equal(reached.statusCode, 200);
  await confirmPaidTest();
  const selected = { action: VerificationExample.Models, commandId: 'switch-models',
    providerId: ProviderExample.Primary,
    expectedRevision: 2, models: [BindingExample.Alternative] };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', selected)).statusCode, 200);
  const choice = { action: BindingExample.Select, commandId: 'switch-default', kind: BindingExample.Default,
    dependantId: 'acme', task: BindingExample.Chat, model: BindingExample.Alternative, expectedRevision: 3,
    expectedProviderSequence: await nats.store.head(ProviderExample.All), expectedBindingSequence: 0 };
  const chosen = await request(HttpMethod.Write, '/api/org/providers/primary/bindings', choice);
  assert.equal(chosen.statusCode, 200, chosen.body);
}

/** Read the revision and saved pause that the switch must confirm. */
async function switchPositions()
{
  const status = await request(HttpMethod.Read, '/api/org/providers/primary/drain');
  assert.equal(status.statusCode, 200);
  const current = providerDrainStatusSchema.parse(status.json());
  return { expectedRevision: current.revision,
    expectedProviderSequence: current.expectedProviderSequence,
    expectedDrainSequence: current.sequence };
}

/** Supply evidence for a call whose final cost had been missing. */
async function appendSwitchSettlement(callId: string, uncertain: boolean)
{
  const settlement = { ...event(`switch-settlement-${uncertain}`, 'budget-acme', 'budget.settled'),
    silo: 'acme', data: { reservationId: callId, permitId: callId, settledCents: 0,
      ...(uncertain ? { outcome: VerificationExample.Unconfirmed } : {}) } };
  const result = await nats.store.append({ event: settlement,
    expectedSequence: await nats.store.head('budget-acme') });
  assert.equal(result.status, WorkStatus.Appended);
}

/** Keep a second connection unsettled without changing the chosen default. */
async function leavePaidTestUnsettled()
{
  // Use another connection so the chosen default stays ready to start the pause.
  const providerId = 'unresolved-paid-test';
  await preparesVerificationProvider(providerId);
  const route = `/api/org/providers/${providerId}/verify`;
  const input = verificationInput('unresolved-test', VerificationExample.PaidTest);
  upstreamReplies.invalidJson = true;
  try {
    const response = await request(HttpMethod.Write, route, input);
    assert.equal(response.statusCode, 200);
    const reservation = actor.state.reservations.at(-1);
    if (!reservation) {
      throw new Error('Expected a reservation for the unresolved model test');
    }
    assert.equal(reservation.settledCents, undefined);
    return reservation.id;
  } finally {
    upstreamReplies.invalidJson = false;
  }
}

/** Check each pause and settlement requirement before switching to managed calls. */
async function switchesAfterRealVerification(kind: typeof ProviderExample.Reachability | typeof VerificationExample.Paid | typeof VerificationExample.Unreserved)
{
  await prepareRealSwitchOn();
  let unresolvedId: string = VerificationExample.Empty;
  if (kind === VerificationExample.Paid) {
    unresolvedId = await leavePaidTestUnsettled();
  }
  if (kind === VerificationExample.Unreserved) {
    unresolvedId = 'ordinary-unreserved';
    const modelCall = { model: 'mcp-zero-cost', priceTableId: 'zero',
      payingGroupId: 'installation-default', assistantId: 'assistant', computerId: 'computer',
      conversationId: 'conversation', turnId: 'turn', threadId: 'thread', requesterId: AccessRole.Owner,
      contextDigest: 'a'.repeat(64), requestId: unresolvedId };
    const dispatch = { callId: unresolvedId, decisionId: 'ordinary-decision',
      bodyDigest: 'b'.repeat(64), modelCall };

    /** Let the test isolate the saved permission check from other reasons to refuse a call. */
    async function fresh()
    {}
    await actor.admitDispatch(dispatch, fresh);
  }
  const drain = { ...await switchPositions(), action: VerificationExample.Start, commandId: 'switch-drain' };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/drain', drain)).statusCode, 200);
  const command = { ...await switchPositions(), commandId: 'real-switch-on' };
  if (unresolvedId) {
    const refused = await request(HttpMethod.Write, '/api/org/providers/primary/switch-on', command);
    assert.equal(refused.statusCode, 403);
    if (kind === VerificationExample.Paid) {
      await actor.effect(unresolvedId, { inputTokens: 10, outputTokens: 2 });
      for await (const row of nats.store.readStream(`effect-${unresolvedId}`)) {
        if (row.event.type === VerificationExample.Observed) {
          await actor.settleRecorded(unresolvedId, row.event.id);
        }
      }
      assert.equal(actor.state.reservations.at(-1)?.settledCents, 1);
    } else {
      await appendSwitchSettlement(unresolvedId, true);
      assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/switch-on', command))
        .statusCode, 403);
      // Supply confirmed evidence as a fixture; ordinary unreserved sends have no completion writer.
      await appendSwitchSettlement(unresolvedId, false);
    }
  }
  const response = await request(HttpMethod.Write, '/api/org/providers/primary/switch-on', command);
  assert.equal(response.statusCode, 200, response.body);
  await runner.rebuild(providers);
  await reopenProviderServer();
  const before = upstreamReplies.calls;
  const repeated = await request(HttpMethod.Write, '/api/org/providers/primary/switch-on', command);
  assert.equal(repeated.statusCode, 200);
  const jsonCheck = expect(received(repeated));
  jsonCheck.toEqual(received(response));
  assert.equal(upstreamReplies.calls, before);
  let markers = 0;
  let reachabilityDispatches = 0;
  for await (const row of nats.store.readStream('budget-acme')) {
    if (row.event.type === ProviderEvent.Enabled)
      markers++;
    if (row.event.type === VerificationExample.Admitted) {
      const dispatch = budgetCallDispatchAdmittedDataSchema.parse(row.event.data);
      if (dispatch.modelCall.model === VerificationExample.ProviderCheck) {
        assert.equal(dispatch.reservationId, undefined);
        reachabilityDispatches++;
      }
    }
  }
  assert.equal(markers, 1);
  assert.equal(reachabilityDispatches, 1);
}
it.each([ProviderExample.Reachability, VerificationExample.Paid, VerificationExample.Unreserved] as const)(
  'switches on after real verification and confirmed spending, including replay (%s)',
  switchesAfterRealVerification, 120_000);
