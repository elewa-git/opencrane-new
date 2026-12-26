/** @file Exercise permission and budget changes before and during provider admission. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

import { providerDispatchedSchema } from '@opencrane/events-models-providers';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { event } from '@opencrane/event-store/testing';
import { pgDb } from '@opencrane/projections/postgres';
import { providers } from '@opencrane/projections/providers';
import { messageObjectSchema } from '@opencrane/protocol-json';

import {
  AccessRole, SharedEvent, MessageField, HttpMethod,
} from '../../../conversations/examples.ts';
import { ProviderExample, BindingExample } from '../examples.ts';
import { ApprovalEvent } from '../../../tools/approvals/decisions/examples.ts';
import {
  nats, dbs, runner, actor, auth, useProviderServices,
} from '../../../support/models/providers/installation.ts';
import {
  request, fetchUrl, verificationInput, preparesVerificationProvider, received,
  readProvider,
} from '../../../support/models/providers/requests.ts';
import { upstreamReplies } from '../../../support/models/providers/upstream.ts';
import { VerificationExample } from '../../../support/models/providers/examples.ts';

useProviderServices();

/** Keep a delayed dispatch uncertain when the provider never saw it. */
async function recordsLateDispatchAcknowledgement(action: typeof ProviderExample.Reachability | typeof VerificationExample.PaidTest)
{
  const commandId = `late-dispatch-ack-${action}`;
  await preparesVerificationProvider(commandId);
  const input = verificationInput(commandId, action);
  const originalAppend = nats.store.append.bind(nats.store);
  let acknowledgement: Promise<void> | undefined;

  /** Hold the reply until the saved permission can no longer be used. */
  async function delayDispatchReply(command: Parameters<typeof originalAppend>[0])
  {
    const result = await originalAppend(command);
    const parsed = parseEventByType(command.event);
    if (parsed.success && parsed.event.type === VerificationExample.Dispatched) {
      acknowledgement = delay(2500);
      await acknowledgement;
    }
    return result;
  }
  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(delayDispatchReply);
  const originalFetch = globalThis.fetch;
  let gatewayStatus: number | undefined;

  /** Record the status of the outgoing verification request. */
  async function observeGateway(resource: Parameters<typeof fetch>[0],
    options?: Parameters<typeof fetch>[1])
  {
    const response = await originalFetch(resource, options);
    const url = fetchUrl(resource);
    if (url.includes('/providers/openai/')) {
      gatewayStatus = response.status;
    }
    return response;
  }
  const gatewayRequest = vi.spyOn(globalThis, 'fetch');
  gatewayRequest.mockImplementation(observeGateway);
  const before = upstreamReplies.calls;
  try {
    const response = await request(HttpMethod.Write, `/api/org/providers/${commandId}/verify`, input);
    assert.equal(response.statusCode, 200);
    assert.equal(gatewayStatus, 503);
    assert.equal(upstreamReplies.calls, before);
    const rows: StoredEvent[] = [];
    for await (const row of nats.store.readStream(`provider-${commandId}`)) {
      rows.push(row);
    }

    /** Identify the saved dispatch belonging to the current request. */
    function dispatchedAttempt(row: (typeof rows)[number])
    {
      const parsed = parseEventByType(row.event);
      if (!parsed.success || parsed.event.type !== VerificationExample.Dispatched) {
        return false;
      }
      return providerDispatchedSchema.parse(parsed.event.data).attemptId === commandId;
    }
    assert.equal(rows.some(dispatchedAttempt), true);
    const status = await request(HttpMethod.Read, `/api/org/providers/${commandId}/changes/${commandId}`);
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed });
    if (action === VerificationExample.PaidTest) {
      assert.equal(actor.state.reservations.at(-1)?.settledCents, undefined);
    }
  } finally {
    await acknowledgement;
    gatewayRequest.mockRestore();
    writer.mockRestore();
  }
}
it.each([ProviderExample.Reachability, VerificationExample.PaidTest] as const)(
  'a stored %s dispatch with a late admission reply records unknown without upstream contact',
  recordsLateDispatchAcknowledgement);

/** Release undispatched money when the audit append fails. */
async function releasesReservationWhenAuditFails()
{
  const providerId = 'audit-failure';
  await preparesVerificationProvider(providerId);
  const input = verificationInput('audit-failure-test', VerificationExample.PaidTest);
  const originalAppend = nats.store.append.bind(nats.store);

  /** Reject just the audit event and leave all other writes working. */
  async function unavailableAudit(command: Parameters<typeof originalAppend>[0])
  {
    const parsed = parseEventByType(command.event);
    if (parsed.success && parsed.event.type === ApprovalEvent.Recorded) {
      return { status: BindingExample.Unavailable, cause: new Error('Fixture audit outage') };
    }
    return originalAppend(command);
  }
  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(unavailableAudit);
  const before = upstreamReplies.calls;
  try {
    const response = await request(HttpMethod.Write, `/api/org/providers/${providerId}/verify`, input);
    assert.equal(response.statusCode, 503);
  } finally {
    writer.mockRestore();
  }
  const reservation = actor.state.reservations.at(-1);
  assert.ok(reservation);
  assert.equal(upstreamReplies.calls, before);
  // A call that expired before dispatch has no effect to settle.
  const expired = new Date(Date.parse(reservation.time) + 180_001);
  const clock = vi.spyOn(actor, 'now');
  clock.mockReturnValue(expired);
  try {
    await actor.expire();
  } finally {
    clock.mockRestore();
  }
  assert.equal(await nats.store.head(`security-${reservation.id}`), 0);
  assert.equal(reservation.settledCents, 0);
  const statusUrl = `/api/org/providers/${providerId}/changes/${input.commandId}`;
  const responseCheck = expect(await readProvider(statusUrl));
  responseCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed });
  assert.equal((await request(HttpMethod.Write, `/api/org/providers/${providerId}/verify`,
    input)).statusCode, 200);
  assert.equal(upstreamReplies.calls, before);
}
it('an unavailable audit releases undispatched money without an expiry security alert',
  releasesReservationWhenAuditFails);
const preReservationRefusals = [
  { change: VerificationExample.Configuration, status: 409 },
  { change: VerificationExample.RoleChange, status: 403 },
  { change: 'iam', status: 503 },
] as const;

/** Confirm the refusal when permission changes before money can be reserved. */
async function finishesPreReservationRefusal(scenario: (typeof preReservationRefusals)[number])
{
  const providerId = `before-reservation-${scenario.change}`;
  await preparesVerificationProvider(providerId);
  const input = verificationInput(providerId, VerificationExample.PaidTest);
  const originalAppend = nats.store.append.bind(nats.store);
  let roleChange: EventEnvelope | undefined;

  /** Change the configuration or role after saving the verification request. */
  async function changeAfterRequest(command: Parameters<typeof originalAppend>[0])
  {
    const result = await originalAppend(command);
    const parsed = parseEventByType(command.event);
    if (!parsed.success || parsed.event.type !== VerificationExample.Requested) {
      return result;
    }
    if (scenario.change === VerificationExample.Configuration) {
      const selection = { action: VerificationExample.Models, commandId: `${providerId}-models`, providerId,
        expectedRevision: 2, models: [BindingExample.Alternative] };
      assert.equal((await request(HttpMethod.Write, '/api/org/providers', selection)).statusCode, 200);
    } else {
      const newRole = scenario.change === VerificationExample.RoleChange ? AccessRole.Member : AccessRole.Admin;
      roleChange = { ...event(`${providerId}-role`, VerificationExample.OwnerStream,
        SharedEvent.MemberRoleChanged),
        silo: 'acme', correlation: {}, principal: { kind: MessageField.Human, id: AccessRole.Owner },
        data: { memberId: AccessRole.Owner, previousRole: AccessRole.Owner, newRole,
          changedBy: AccessRole.Owner } };
      const roleCommand = { event: roleChange,
        expectedSequence: await nats.store.head(VerificationExample.OwnerStream) };
      await originalAppend(roleCommand);
    }
    return result;
  }
  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(changeAfterRequest);
  const before = upstreamReplies.calls;
  const reservationCount = actor.state.reservations.length;
  try {
    const response = await request(HttpMethod.Write, `/api/org/providers/${providerId}/verify`, input);
    assert.equal(response.statusCode, scenario.status);
  } finally {
    writer.mockRestore();
    if (roleChange) {
      await auth.handler.handle(roleChange, pgDb(dbs.queue));
      const restored = { ...event(`${providerId}-restore`, VerificationExample.OwnerStream,
        SharedEvent.MemberRoleChanged),
        silo: 'acme', correlation: {}, principal: { kind: MessageField.Human, id: AccessRole.Owner },
        data: { memberId: AccessRole.Owner, previousRole: scenario.change === VerificationExample.RoleChange ? AccessRole.Member : AccessRole.Admin,
          newRole: AccessRole.Owner, changedBy: AccessRole.Owner } };
      const restoreCommand = { event: restored,
        expectedSequence: await nats.store.head(VerificationExample.OwnerStream) };
      await nats.store.append(restoreCommand);
      await auth.handler.handle(restored, pgDb(dbs.queue));
    }
  }
  const statusUrl = `/api/org/providers/${providerId}/changes/${input.commandId}`;
  const responseCheck = expect(await readProvider(statusUrl));
  responseCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed });
  assert.equal(actor.state.reservations.length, reservationCount);
  assert.equal(upstreamReplies.calls, before);
}
it.each(preReservationRefusals)(
  'a refusal at $change before reservation finishes the attempt as unknown',
  finishesPreReservationRefusal,
);

/** Keep the cost and result linked to the revision that was checked. */
async function recordsResultAfterRevisionChanges()
{
  const providerId = 'changing';
  const create = { action: VerificationExample.Create, providerId, commandId: 'create-changing',
    expectedRevision: 0, provider: ProviderExample.Service, name: 'Changing' };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', create)).statusCode, 200);
  for await (const row of nats.store.readStream('provider-changing')) {
    await auth.handler.handle(row.event, pgDb(dbs.queue));
  }
  const key = { commandId: 'key-changing', expectedRevision: 1, key: 'fixture-changing' };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/changing/key', key)).statusCode, 200);
  const originalFetch = globalThis.fetch;

  /** Select a new model while the original verification is running. */
  async function changeWhileCalling(resource: Parameters<typeof fetch>[0],
    options?: Parameters<typeof fetch>[1])
  {
    const response = await originalFetch(resource, options);
    const url = fetchUrl(resource);
    if (url.endsWith('/providers/openai/test')) {
      const selection = { action: VerificationExample.Models, commandId: 'models-changing', providerId,
        expectedRevision: 2, models: [BindingExample.Alternative] };
      assert.equal((await request(HttpMethod.Write, '/api/org/providers', selection)).statusCode, 200);
    }
    return response;
  }
  const gatewayRequest = vi.spyOn(globalThis, 'fetch');
  gatewayRequest.mockImplementation(changeWhileCalling);
  try {
    const input = { commandId: 'test-changing', expectedRevision: 2, action: VerificationExample.PaidTest,
      model: BindingExample.Alternative, priceTableId: 'openai-2026-10-02-all-eur95',
      consent: true };
    const response = await request(HttpMethod.Write, '/api/org/providers/changing/verify', input);
    assert.equal(response.statusCode, 200);
    const status = await request(HttpMethod.Read, '/api/org/providers/changing/changes/test-changing');
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: ProviderExample.Pass, revision: 2, currentRevision: 3 });
    assert.equal(actor.state.reservations.at(-1)?.settledCents, 1);
    await runner.rebuild(providers);
    const detail = await request(HttpMethod.Read, '/api/org/providers/changing');
    const subsequentReply = expect(received(detail));
    subsequentReply.toMatchObject({ rows: [{ revision: 3,
      status: VerificationExample.SavedWithoutCheck }] });
  } finally {
    gatewayRequest.mockRestore();
  }
}
it('a revision change during a model call cannot prevent recording its settled result',
  recordsResultAfterRevisionChanges);

/** Resolve duplicate commands against the in-flight attempt. */
async function keepsLiveVerificationRunning()
{
  const providerId = 'live-retry';
  await preparesVerificationProvider(providerId);
  const input = verificationInput('live-retry-test', VerificationExample.PaidTest);
  const verifyUrl = `/api/org/providers/${providerId}/verify`;
  const originalAppend = nats.store.append.bind(nats.store);
  let retryChecked = false;
  let retryWroteNothing = false;

  /** Submit the duplicate only after the original request has been authorised. */
  async function retryAfterAllow(command: Parameters<typeof originalAppend>[0])
  {
    const result = await originalAppend(command);
    const parsed = parseEventByType(command.event);
    if (!parsed.success || parsed.event.type !== ApprovalEvent.Recorded) {
      return result;
    }
    const decision = decisionRecordedDataSchema.parse(parsed.event.data);
    if (decision.reason !== VerificationExample.Verification) {
      return result;
    }
    const sequenceBeforeRetry = await nats.store.head();
    const retried = await request(HttpMethod.Write, verifyUrl, input);
    assert.equal(retried.statusCode, 200);
    const sequenceAfterRetry = await nats.store.head();
    retryWroteNothing = sequenceAfterRetry === sequenceBeforeRetry;
    retryChecked = true;
    return result;
  }

  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(retryAfterAllow);
  const before = upstreamReplies.calls;
  try {
    const first = await request(HttpMethod.Write, verifyUrl, input);
    assert.equal(first.statusCode, 200);
    assert.equal(retryChecked, true);
    assert.equal(retryWroteNothing, true);
    assert.equal(upstreamReplies.calls - before, 1);
    const statusUrl = `/api/org/providers/${providerId}/changes/${input.commandId}`;
    const status = await request(HttpMethod.Read, statusUrl);
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: ProviderExample.Pass });
    assert.equal(actor.state.reservations.at(-1)?.settledCents, 1);
  } finally {
    writer.mockRestore();
  }
}

it('a same-id retry during a live check writes nothing and lets the first check pass',
  keepsLiveVerificationRunning);

/** Exercise current and older reservations that expire before admission. */
async function expiresBeforeProviderAdmission(legacy: boolean)
{
  const providerId = `expiry-before-admission-${legacy}`;
  await preparesVerificationProvider(providerId);
  const input = verificationInput(`check-${providerId}`, VerificationExample.PaidTest);
  const append = nats.store.append.bind(nats.store);
  const beforeRequests = upstreamReplies.calls;
  let expired = false;

  /** Move the clock past expiry after recording the access decision. */
  async function expireAfterAudit(command: Parameters<typeof append>[0])
  {
    const parsed = parseEventByType(command.event);
    if (legacy && parsed.success && parsed.event.type === VerificationExample.Reserved) {
      const payload = messageObjectSchema.parse(parsed.event.data);
      delete payload['dispatchGate'];
      if (typeof command.event !== 'object' || command.event === null) {
        throw new Error('Missing reservation event fixture');
      }
      Reflect.set(command.event, 'data', payload);
    }
    const result = await append(command);
    if (parsed.success && parsed.event.type === ApprovalEvent.Recorded && !expired) {
      expired = true;
      const reservationTime = Date.parse(actor.state.reservations.at(-1)!.time);
      const clock = vi.spyOn(actor, 'now');
      clock.mockReturnValue(new Date(reservationTime + 181_000));
      try {
        await actor.expire();
      } finally {
        clock.mockRestore();
      }
    }
    return result;
  }
  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(expireAfterAudit);
  try {
    const response = await request(HttpMethod.Write, `/api/org/providers/${providerId}/verify`, input);
    assert.equal(response.statusCode, 200);
    assert.equal(expired, true);
    assert.equal(upstreamReplies.calls, beforeRequests);
    const reservation = actor.state.reservations.at(-1)!;
    if (legacy) {
      assert.equal(reservation.dispatchGate, undefined);
      assert.equal(reservation.settledCents, undefined);

      /** Reopen the budget at a known time to check the recovered reservation. */
      function earlierClock()
      {
        return new Date(reservation.time);
      }
      const recovered = new BudgetActor(nats.store, 'acme', earlierClock);
      await recovered.start();
      const dispatch = { callId: reservation.call.requestId!,
        decisionId: `${reservation.call.requestId}:allow`, bodyDigest: '0'.repeat(64),
        reservationId: reservation.id, modelCall: reservation.call };

      /** Let the test isolate the saved permission check from other reasons to refuse a call. */
      async function fresh()
      {}
      const closed = expect(recovered.admitDispatch(dispatch, fresh));
      await closed.rejects.toThrow('no longer open');
      assert.equal(recovered.state.reservations.at(-1)?.settledCents, undefined);
    } else {
      assert.equal(reservation.settledCents, 0);
    }
    assert.equal(upstreamReplies.calls, beforeRequests);
  } finally {
    writer.mockRestore();
  }
}
it.each([false, true])('expiry before provider admission sends nothing (legacy call: %s)',
  expiresBeforeProviderAdmission);
