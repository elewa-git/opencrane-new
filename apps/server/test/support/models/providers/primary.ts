/** @file Prepare a working connection at the revision needed by the selected test. */

import assert from 'node:assert/strict';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { expect } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { pgDb } from '@opencrane/projections/postgres';
import { providers } from '@opencrane/projections/providers';
import { providerChangeReceiptSchema } from '@opencrane/protocol-models-providers/registry';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { AccessRole, WorkStatus, HttpMethod } from '../../../conversations/examples.ts';
import { ProviderExample, BindingExample } from '../../../models/providers/examples.ts';
import { nats, dbs, runner, actor, auth } from './installation.ts';
import {
  request, verificationInput, received, readProvider,
} from './requests.ts';
import { upstreamReplies } from './upstream.ts';
import { VerificationExample } from './examples.ts';

const collection = '/api/org/providers';
const credentials = '/api/org/providers/primary/key';
const verification = '/api/org/providers/primary/verify';
const connection = { providerId: ProviderExample.Primary, provider: ProviderExample.Service,
  name: 'Primary' };

/** Check that each setup command was accepted before submitting the next one. */
async function submit(path: string, payload: z.infer<typeof messageObjectSchema>)
{
  const response = await request(HttpMethod.Write, path, payload);
  assert.equal(response.statusCode, 200, response.body);
}

/** Grant the owner access to a newly registered connection at revision one. */
export async function registerPrimary()
{
  const input = { ...connection, action: VerificationExample.Create, commandId: 'create-primary',
    expectedRevision: 0 };
  await submit(collection, input);
  for await (const row of nats.store.readStream('provider-primary')) {
    await auth.handler.handle(row.event, pgDb(dbs.queue));
  }
}

/** Save the first key and bring the settings read up to date at revision two. */
export async function savePrimary()
{
  await registerPrimary();
  const key = 'fixture-provider-key-never-in-events';
  await submit(credentials, { commandId: 'save-primary', expectedRevision: 1, key });
  await runner.run(providers);
}

/** Record an explicit skip before checking whether the service can be reached. */
export async function skipPrimary()
{
  await savePrimary();
  await submit(verification, { commandId: 'skip-primary', expectedRevision: 2,
    action: VerificationExample.Skip });
  await runner.run(providers);
}

/** Confirm the key works without charging for a model reply. */
export async function reachPrimary()
{
  await skipPrimary();
  await submit(verification, verificationInput('reach-primary', ProviderExample.Reachability));
  await runner.run(providers);
}

/** Pay for one answer so the next change can invalidate an existing result. */
export async function verifyPrimary()
{
  await reachPrimary();
  await submit(verification, verificationInput('test-primary', VerificationExample.PaidTest));
  await runner.run(providers);
  assert.equal(actor.state.reservations[0]?.settledCents, 1);
}

/** Check the replacement key independently of any result for the previous revision. */
export async function rotatePrimary()
{
  await verifyPrimary();
  const key = 'fixture-rotated-key';
  await submit(credentials, { commandId: 'rotate-primary', expectedRevision: 2, key });
  const reach = { commandId: 'fresh-rotated-check', expectedRevision: 3,
    action: ProviderExample.Reachability };
  await submit(verification, reach);
}

/** Leave one charge unresolved after a successful test at the previous revision. */
export async function leaveUncertainCharge()
{
  await rotatePrimary();
  const payload = { ...verificationInput('unknown-test', VerificationExample.PaidTest),
    expectedRevision: 3 };
  upstreamReplies.failure = 504;
  try {
    await submit(verification, payload);
  } finally {
    upstreamReplies.failure = 0;
  }
  assert.equal(actor.state.reservations.length, 2);
  assert.equal(actor.state.reservations[1]?.settledCents, undefined);
}

/** Charge enough tokens to cross the ceiling, then record a refused paid attempt. */
export async function reachSpendingLimit()
{
  await leaveUncertainCharge();
  await actor.configure({ scope: VerificationExample.Global, ceilingCents: 1, dailyCeilingCents: 1,
    setBy: AccessRole.Owner });
  const payload = { ...verificationInput('cross-limit', VerificationExample.PaidTest), expectedRevision: 3 };
  const original = upstreamReplies.inputTokens;
  upstreamReplies.inputTokens = 120_000;
  try {
    await submit(verification, payload);
  } finally {
    upstreamReplies.inputTokens = original;
  }
  await submit(verification, { ...payload, commandId: 'budget-test' });
  assert.equal(actor.state.reservations.length, 3);
}

/** Select the primary models at revision four without granting anyone access. */
export async function selectPrimaryModels()
{
  await rotatePrimary();
  const input = {
    action: VerificationExample.Models, commandId: 'select-models', providerId: ProviderExample.Primary,
    expectedRevision: 3, models: [BindingExample.Alternative, 'gpt-6.1-sol'],
  };
  await submit(collection, input);
  await runner.run(providers);
}

/** Store the replacement key at revision five before dispatch and replay checks. */
export async function replacePrimaryKey()
{
  await selectPrimaryModels();
  const key = 'fixture-lost-key';
  await submit(credentials, { commandId: 'lost-key-reply', expectedRevision: 4, key });
  await runner.run(providers);
}

/** Change the selected models so a competing save can start from revision six. */
export async function changePrimaryModels()
{
  await replacePrimaryKey();
  const input = {
    action: VerificationExample.Models, commandId: 'orphan-key-config', providerId: ProviderExample.Primary,
    expectedRevision: 5, models: [BindingExample.Alternative],
  };
  await submit(collection, input);
}

/** Compare a credential with the forwarded authorisation header without recording the key. */
export function keyHash(key: string)
{
  const hash = createHash('sha256');
  hash.update(`Bearer ${key}`);
  return hash.digest('hex');
}

/** Register the connection and check replay returns its original receipt. */
export async function confirmCreation()
{
  const input = { action: VerificationExample.Create, commandId: 'create-primary',
    providerId: ProviderExample.Primary,
    provider: ProviderExample.Service, name: 'Primary', expectedRevision: 0 };
  const first = await request(HttpMethod.Write, '/api/org/providers', input);
  assert.equal(first.statusCode, 200);
  for await (const row of nats.store.readStream('provider-primary')) {
    await auth.handler.handle(row.event, pgDb(dbs.queue));
  }
  const jsonCheck = expect(received(first));
  jsonCheck.toMatchObject({ status: WorkStatus.Appended, providerId: ProviderExample.Primary, revision: 1 });
  const repeat = await request(HttpMethod.Write, '/api/org/providers', input);
  const subsequentReply = expect(received(repeat));
  subsequentReply.toEqual(received(first));
  const status = await request(HttpMethod.Read, '/api/org/providers/primary/changes/create-primary');
  const receipt = expect(providerChangeReceiptSchema.parse(status.json()));
  receipt.toMatchObject({ status: WorkStatus.Appended, revision: 1 });
}

/** Save the key twice with the same command and check that no event contains its value. */
export async function confirmKeySave()
{
  const key = 'fixture-provider-key-never-in-events';
  const input = { commandId: 'save-primary', expectedRevision: 1, key };
  const saved = await request(HttpMethod.Write, '/api/org/providers/primary/key', input);
  assert.equal(saved.statusCode, 200);
  const jsonCheck = expect(received(saved));
  jsonCheck.toMatchObject({ status: WorkStatus.Appended, revision: 2, clearKey: true });
  const repeat = await request(HttpMethod.Write, '/api/org/providers/primary/key', input);
  const subsequentReply = expect(received(repeat));
  subsequentReply.toEqual(received(saved));
  const status = await request(HttpMethod.Read, '/api/org/providers/primary/changes/save-primary');
  const receipt = expect(providerChangeReceiptSchema.parse(status.json()));
  receipt.toMatchObject({ status: WorkStatus.Appended, revision: 2 });
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream('provider-primary')) rows.push(row);
  const stringifyCheck = expect(JSON.stringify(rows));
  stringifyCheck.not.toContain(key);
}

/** Check the saved answer, one charge and the absence of private headers upstream. */
export async function confirmPaidTest()
{
  const input = { commandId: 'test-primary', expectedRevision: 2, action: VerificationExample.PaidTest,
    model: BindingExample.Alternative, priceTableId: 'openai-2026-10-02-all-eur95',
    consent: true };
  const before = upstreamReplies.calls;
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify',
    input)).statusCode, 200);
  await runner.run(providers);
  const responseCheck = expect(await readProvider('/api/org/providers/primary'));
  responseCheck.toMatchObject({
    rows: [{ status: ProviderExample.Ready, modelAnswer: { revision: 2, outcome: ProviderExample.Pass,
      model: BindingExample.Alternative, settledCents: 1 } }] });
  assert.equal(actor.state.reservations.length, 1);
  assert.equal(actor.state.reservations[0]?.amountCents, 0);
  assert.equal(actor.state.reservations[0]?.settledCents, 1);
  assert.equal(actor.state.reservations[0]?.call.conversationId, 'provider-primary');
  await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
  assert.equal(upstreamReplies.calls - before, 1);
  const upstreamHeadersCheck = expect(upstreamReplies.headers);
  upstreamHeadersCheck.not.toContain('x-provider-token');
  upstreamHeadersCheck.not.toContain('x-provider-command');
  upstreamHeadersCheck.not.toContain('x-provider-key');
}
