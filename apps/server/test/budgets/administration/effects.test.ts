/** @file Verify which administrators can read and resolve an unsettled model call. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

import { EffectEventType } from '@opencrane/events-effects';
import { EffectEvidenceKind, EffectResolution } from '@opencrane/events-effects/values';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { settlementHandler } from '@opencrane/budgets-writer/settlement-handler';
import { history } from '@opencrane/event-store/event-history';
import { pgDb } from '@opencrane/projections-database/postgres';
import {
  effectDetailResponseSchema, effectListResponseSchema,
} from '@opencrane/protocol-models-effects';
import { messageObjectSchema } from '@opencrane/protocol-json';

import {
  beginPrivateCall, checkSpendingEffects, observedCall,
} from '../../support/budgets/private-calls.ts';
import {
  ActorId, AccessRole, SessionFrame, SharedEvent, HttpMethod,
} from '../../conversations/examples.ts';
import { IntegrationExample } from '../../tools/integrations/support/examples.ts';
import { AdministrationExample } from '../../support/tools/administration/examples.ts';
import {
  config, dbs, nats, app, authorisation, actor, decision, headers,
  useIntegrationServices, fixture, append,
} from '../../support/tools/administration/installation.ts';

useIntegrationServices();

/** Check both ends of the effects list within the same response time budget. */
async function listsPendingAndSettledCalls()
{
  const permits: string[] = [];
  for (let index = 0; index < 50; index++) {
    const permitId = await beginPrivateCall(actor);
    permits.push(permitId);
    await actor.effect(permitId, index < 25 ? undefined : { inputTokens: 1, outputTokens: 1 });
    if (index >= 25) {
      const entries = await history(nats.store, `effect-${permitId}`, AdministrationExample.Silo);
      const observed = entries.find(observedCall);
      assert.ok(observed);
      await actor.settleRecorded(permitId, observed.event.id);
    }
  }
  const head = await nats.store.head();
  const started = performance.now();
  const response = await app.inject({ url: '/api/org/effects', headers: headers('oidc-alice') });
  const listMs = performance.now() - started;
  assert.equal(response.statusCode, 200);
  assert.ok(listMs < 2000);
  assert.equal(response.headers['cache-control'], 'no-store');
  const { effects } = effectListResponseSchema.parse(response.json());
  checkSpendingEffects(effects, permits);
  const detailMs: number[] = [];
  for (const index of [0, 49]) {
    const detailStarted = performance.now();
    const detail = await app.inject({ url: `/api/org/effects/${permits[index]!}`,
      headers: headers(AdministrationExample.AdminSubject) });
    const elapsed = performance.now() - detailStarted;
    detailMs.push(elapsed);
    assert.equal(detail.statusCode, 200);
    assert.ok(elapsed < 2000);
    const parsedDetail = effectDetailResponseSchema.parse(detail.json());
    assert.partialDeepStrictEqual(parsedDetail, effects[index]!);
  }
  assert.equal(await nats.store.head(), head);
  console.info('Effect HTTP timings (ms)', { listMs, detailMs });
}

it('lists 50 unresolved and settled calls and reads their details within two seconds',
  listsPendingAndSettledCalls, 60_000);

/** Replay the resolution only after the operator has supplied evidence. */
function savedResolution(row: StoredEvent)
{
  return row.event.type === EffectEventType.Resolved;
}

/** Deliver one accepted resolution twice and check the final charge through the public API. */
async function settlesSavedResolution()
{
  const permitId = await beginPrivateCall(actor);
  await actor.effect(permitId);
  const url = `/api/org/effects/${permitId}`;
  const operatorHeaders = headers('oidc-alice');
  const status = await app.inject({ method: HttpMethod.Read, url, headers: operatorHeaders });
  assert.equal(status.statusCode, 200);
  const body = effectDetailResponseSchema.parse(status.json());
  assert.equal(body.state, 'outcome_unknown');
  for (const privateValue of ['private-conversation', 'private-turn', 'private-thread', 'requesterId',
    'contextDigest', 'authorization'])
    assert.ok(!status.body.includes(privateValue));
  assert.equal((await app.inject({ method: HttpMethod.Read, url: '/api/org/effects',
    headers: headers(AdministrationExample.AdminSubject) })).statusCode, 200);
  assert.equal((await app.inject({ method: HttpMethod.Read, url })).statusCode, 401);
  assert.equal((await app.inject({ method: HttpMethod.Read, url,
    headers: headers('oidc-bob') })).statusCode, 403);
  assert.equal((await app.inject({ method: HttpMethod.Read, url, headers: headers('oidc-alice',
    IntegrationExample.Other) })).statusCode, 403);
  const payload = { commandId: 'resolve-safe', expectedSequence: body.sequence,
    outcome: EffectResolution.Released, settledCents: 0,
    evidence: [{ kind: EffectEvidenceKind.DispatchRecord, reference: 'dispatch-check-1',
      digest: 'b'.repeat(64), notDispatched: true }] };
  assert.equal((await app.inject({ method: HttpMethod.Write, url: `${url}/resolve`,
    headers: headers('oidc-alice'), payload })).statusCode, 403);
  const head = await nats.store.head(AdministrationExample.BudgetStream);
  const resolveHeaders = { ...operatorHeaders, origin: new URL(config.redirectUri).origin,
    'x-csrf-token': body.csrf };
  const effectHead = await nats.store.head(`effect-${permitId}`);
  const receipt = { kind: EffectEvidenceKind.ProviderReceipt, reference: 'receipt',
    digest: 'a'.repeat(64), amountCents: 1 };
  const example = JSON.stringify({ ...payload, outcome: EffectResolution.Settled, settledCents: 1,
    evidence: [receipt] });
  for (const fractional of ['0.99999999999999999', '1.00000000000000001', '1e-324']) {
    const raw = example.replace('"settledCents":1', `"settledCents":${fractional}`);
    assert.equal((await app.inject({ method: HttpMethod.Write, url: `${url}/resolve`,
      headers: { ...resolveHeaders, 'content-type': 'application/json' }, payload: raw })).statusCode, 400);
    const badReceipt = example.replace('"amountCents":1', `"amountCents":${fractional}`);
    assert.equal((await app.inject({ method: HttpMethod.Write, url: `${url}/resolve`,
      headers: { ...resolveHeaders, 'content-type': 'application/json' },
      payload: badReceipt })).statusCode, 400);
    assert.equal(await nats.store.head(`effect-${permitId}`), effectHead);
  }
  assert.equal((await app.inject({ method: HttpMethod.Write, url: `${url}/resolve`,
    headers: resolveHeaders, payload })).statusCode, 202);
  assert.equal((await app.inject({ method: HttpMethod.Write, url: `${url}/resolve`,
    headers: resolveHeaders, payload })).statusCode, 202);
  assert.equal(await nats.store.head(AdministrationExample.BudgetStream),
    head); // The command appends only to the effect stream.
  const after = await app.inject({ method: HttpMethod.Read, url, headers: headers('oidc-alice') });
  const pending = effectDetailResponseSchema.parse(after.json());
  assert.equal(pending.state, 'resolution_pending');
  assert.equal(pending.resolution?.outcome, AdministrationExample.Released);
  assert.equal(pending.resolution?.settledCents, 0);
  const evidence = await history(nats.store, `effect-${permitId}`, AdministrationExample.Silo);
  const resolution = evidence.find(savedResolution);
  assert.ok(resolution);
  const settlement = settlementHandler(decision.budgetUrl);
  await settlement.handle(resolution.event, pgDb(dbs.queue));
  await settlement.handle(resolution.event, pgDb(dbs.queue));
  const completed = await app.inject({ method: HttpMethod.Read, url, headers: operatorHeaders });
  const settled = effectDetailResponseSchema.parse(completed.json());
  assert.equal(settled.state, AdministrationExample.Released);
  assert.equal(settled.settledCents, 0);
}

it('exposes safe effect evidence to Owner/Admin, refuses other identities and records a resolution without dispatch',
  settlesSavedResolution);

/** Check a valid effect read after a delayed budget history load. */
async function readsSlowEffects(view: typeof AdministrationExample.List | typeof AdministrationExample.Detail)
{
  const permitId = await beginPrivateCall(actor);
  await actor.effect(permitId);
  const readStream = nats.store.readStream.bind(nats.store);
  type StreamArguments = Parameters<typeof nats.store.readStream>;

  /** Delay the budget history independently of the access check. */
  async function* slowBudgetRead(...streamArguments: StreamArguments)
  {
    if (streamArguments[0] === AdministrationExample.BudgetStream) {
      await delay(2200);
    }
    yield* readStream(...streamArguments);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(slowBudgetRead);
  let url = '/api/org/effects';
  if (view === AdministrationExample.Detail) {
    url = `${url}/${permitId}`;
  }
  try {
    const response = await app.inject({ url, headers: headers(AdministrationExample.AdminSubject) });
    assert.equal(response.statusCode, 200);

    /** Identify reads that check the administrator’s current membership. */
    function isAdminRead(call: StreamArguments)
    {
      return call[0] === AdministrationExample.AdminStream;
    }
    const adminReads = reads.mock.calls.filter(isAdminRead);
    assert.equal(adminReads.length, 1);
  } finally {
    reads.mockRestore();
  }
}

it.each([AdministrationExample.List, AdministrationExample.Detail] as const)(
  'returns the effect %s after a read longer than the write access limit', readsSlowEffects,
);

/** Deny the original reader after their membership ends. */
async function refusesAdminRemovedDuringEffectRead(view: typeof AdministrationExample.List | typeof AdministrationExample.Detail)
{
  const permitId = await beginPrivateCall(actor);
  await actor.effect(permitId);
  const readStream = nats.store.readStream.bind(nats.store);
  type StreamArguments = Parameters<typeof nats.store.readStream>;
  let removed = false;

  /** Withdraw permission before the effect read completes. */
  async function* removeAdminDuringRead(...streamArguments: StreamArguments)
  {
    yield* readStream(...streamArguments);
    if (streamArguments[0] === AdministrationExample.BudgetStream && !removed) {
      removed = true;
      const removal = fixture(IntegrationExample.MemberRemoved, AdministrationExample.AdminStream, {
        memberId: 'amina', removedBy: ActorId.Alice,
      });
      await append(removal);
      // Leave OpenFGA and the member table behind to prove the saved removal wins.
    }
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(removeAdminDuringRead);
  let url = '/api/org/effects';
  if (view === AdministrationExample.Detail) {
    url = `${url}/${permitId}`;
  }
  try {
    const response = await app.inject({ url, headers: headers(AdministrationExample.AdminSubject) });
    assert.equal(response.statusCode, 403);
    const jsonCheck = expect(messageObjectSchema.parse(response.json()));
    jsonCheck.toEqual({ status: SessionFrame.Refused });
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain(permitId);
  } finally {
    reads.mockRestore();
  }
}

it.each([AdministrationExample.List, AdministrationExample.Detail] as const)(
  'refuses the effect %s when the admin is removed during the read',
  refusesAdminRemovedDuringEffectRead,
);

/** Start the access check after the budget history is available. */
async function resolvesAfterBudgetRead(removeDuringRead: boolean)
{
  const call = {
    model: 'gpt-6.1-sol', priceTableId: 'openai-2026-10-02-all-eur95',
    computerId: 'computer', assistantId: 'personal-alice', requesterId: ActorId.Alice,
    conversationId: 'private-conversation', turnId: SessionFrame.Turn, threadId: 'thread',
    payingGroupId: 'installation-default', contextDigest: '0'.repeat(64),
  };
  const permitId = await actor.beginCall(call);
  await actor.effect(permitId);
  const url = `/api/org/effects/${permitId}`;
  const sessionHeaders = headers(AdministrationExample.AdminSubject);
  const detail = await app.inject({ url, headers: sessionHeaders });
  const body = effectDetailResponseSchema.parse(detail.json());
  const payload = {
    commandId: 'resolve-after-history', expectedSequence: body.sequence,
    outcome: AdministrationExample.Released, settledCents: 0,
    evidence: [{ kind: AdministrationExample.DispatchRecord, reference: 'dispatch-check',
      digest: 'a'.repeat(64), notDispatched: true }],
  };
  const read = nats.store.readStream.bind(nats.store);
  const realNow = performance.now.bind(performance);
  let offset = 0;

  /** Control elapsed time without sleeping while the history is read. */
  function now()
  {
    return realNow() + offset;
  }
  // Advance the clock without a wall-clock assertion or a slow test on the shared box.
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);

  /** Advance the clock while reading the previous budget events. */
  async function* delayedHistory(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] === AdministrationExample.BudgetStream) {
      offset += 2500;
      if (removeDuringRead) {
        const removal = fixture(IntegrationExample.MemberRemoved, AdministrationExample.AdminStream, {
          memberId: 'amina', removedBy: ActorId.Alice,
        });
        await nats.seed([removal]);
      }
    }
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(delayedHistory);
  try {
    const requestHeaders = {
      ...sessionHeaders, origin: new URL(config.redirectUri).origin, 'x-csrf-token': body.csrf,
    };
    const result = await app.inject({ method: HttpMethod.Write, url: `${url}/resolve`,
      headers: requestHeaders, payload });
    assert.equal(result.statusCode, removeDuringRead ? 403 : 202);
    const rows = await history(nats.store, `effect-${permitId}`, AdministrationExample.Silo);

    /** Select events that settle the disputed hold. */
    function isResolution(row: (typeof rows)[number])
    {
      return row.event.type === EffectEventType.Resolved;
    }
    assert.equal(rows.filter(isResolution).length, removeDuringRead ? 0 : 1);
  } finally {
    reads.mockRestore();
    clock.mockRestore();
  }
}
it.each([false, true])(
  'resolves after history uses more than the access limit, checking removal (removed: %s)',
  resolvesAfterBudgetRead);

/** Reject an obsolete settlement for a hold another command has released. */
async function refusesHoldReleasedDuringBudgetRead()
{
  const call = {
    model: 'gpt-6.1-sol', priceTableId: 'openai-2026-10-02-all-eur95',
    computerId: 'computer', assistantId: 'personal-alice', requesterId: ActorId.Alice,
    conversationId: 'private-conversation', turnId: SessionFrame.Turn, threadId: 'thread',
    payingGroupId: 'installation-default', contextDigest: '0'.repeat(64),
  };
  const permitId = await actor.beginCall(call);
  const url = `/api/org/effects/${permitId}`;
  const sessionHeaders = headers(AdministrationExample.AdminSubject);
  const detailRequest = { url, headers: sessionHeaders };
  const detail = await app.inject(detailRequest);
  assert.equal(detail.statusCode, 200);
  const body = effectDetailResponseSchema.parse(detail.json());
  const payload = {
    commandId: 'resolve-released-during-history', expectedSequence: body.sequence,
    outcome: AdministrationExample.Settled, settledCents: 300,
    evidence: [{ kind: AdministrationExample.ProviderReceipt, reference: 'receipt',
      digest: 'a'.repeat(64), amountCents: 300 }],
  };
  const read = nats.store.readStream.bind(nats.store);
  const realNow = performance.now.bind(performance);
  let offset = 0;
  let released = false;

  /** Control elapsed time without sleeping while the history is read. */
  function now()
  {
    return realNow() + offset;
  }

  /** Withdraw the hold after the reader has observed its previous state. */
  async function* releaseDuringHistory(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] === AdministrationExample.BudgetStream && !released) {
      released = true;
      await actor.releaseUndispatched(permitId);
      // Advance only the first history read so later events fit within the access limit.
      offset += 2500;
    }
  }
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(releaseDuringHistory);
  try {
    const requestHeaders = {
      ...sessionHeaders, origin: new URL(config.redirectUri).origin, 'x-csrf-token': body.csrf,
    };
    const request = { method: HttpMethod.Write, url: `${url}/resolve`,
      headers: requestHeaders, payload };
    const result = await app.inject(request);
    const rows = await history(nats.store, `effect-${permitId}`, AdministrationExample.Silo);

    /** Select events that settle the disputed hold. */
    function isResolution(row: (typeof rows)[number])
    {
      return row.event.type === EffectEventType.Resolved;
    }
    const stale = expect.soft(result.statusCode);
    stale.toBe(409);
    assert.equal(rows.filter(isResolution).length, 0);
  } finally {
    reads.mockRestore();
    clock.mockRestore();
  }
}
it('refuses a resolution when the hold is released during the first budget read',
  refusesHoldReleasedDuringBudgetRead);

/** Keep the hold when OpenFGA denies the settlement. */
async function refusesResolutionWithoutOpenFgaAdminPermission()
{
  const call = {
    model: 'gpt-6.1-sol', priceTableId: 'openai-2026-10-02-all-eur95',
    computerId: 'computer', assistantId: 'personal-alice', requesterId: ActorId.Alice,
    conversationId: 'private-conversation', turnId: SessionFrame.Turn, threadId: 'thread',
    payingGroupId: 'installation-default', contextDigest: '0'.repeat(64),
  };
  const permitId = await actor.beginCall(call);
  const url = `/api/org/effects/${permitId}`;
  const sessionHeaders = headers(AdministrationExample.AdminSubject);
  const detailRequest = { url, headers: sessionHeaders };
  const detail = await app.inject(detailRequest);
  assert.equal(detail.statusCode, 200);
  const body = effectDetailResponseSchema.parse(detail.json());
  const payload = {
    commandId: 'resolve-without-admin-permission', expectedSequence: body.sequence,
    outcome: AdministrationExample.Settled, settledCents: 300,
    evidence: [{ kind: AdministrationExample.ProviderReceipt, reference: 'receipt',
      digest: 'a'.repeat(64), amountCents: 300 }],
  };
  // Remove only OpenFGA's admin permission; leave the saved membership as admin.
  const changedRole = {
    memberId: 'amina', previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: ActorId.Alice,
  };
  const permissionChange = fixture(SharedEvent.MemberRoleChanged, AdministrationExample.AdminStream,
    changedRole);
  await authorisation.handler.handle(permissionChange, pgDb(dbs.queue));
  const currentPermission = expect(await authorisation.check('amina', AccessRole.Admin));
  currentPermission
    .toMatchObject({ allowed: false, status: AdministrationExample.Ok });
  const requestHeaders = {
    ...sessionHeaders, origin: new URL(config.redirectUri).origin, 'x-csrf-token': body.csrf,
  };
  const request = { method: HttpMethod.Write, url: `${url}/resolve`,
    headers: requestHeaders, payload };
  const result = await app.inject(request);
  const rows = await history(nats.store, `effect-${permitId}`, AdministrationExample.Silo);

  /** Select events that settle the disputed hold. */
  function isResolution(row: (typeof rows)[number])
  {
    return row.event.type === EffectEventType.Resolved;
  }
  const refused = expect.soft(result.statusCode);
  refused.toBe(403);
  assert.equal(rows.filter(isResolution).length, 0);
}
it('refuses a resolution when the saved admin role has no OpenFGA admin permission',
  refusesResolutionWithoutOpenFgaAdminPermission);
