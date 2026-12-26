/** @file Check registration, key storage and the saved details an administrator can read. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { pgDb } from '@opencrane/projections/postgres';
import { providers, readProviders } from '@opencrane/projections/providers';

import { WorkStatus, HttpMethod } from '../../../conversations/examples.ts';
import { ProviderExample } from '../examples.ts';
import {
  dbs, runner, database, useProviderServices,
} from '../../../support/models/providers/installation.ts';
import { request, received } from '../../../support/models/providers/requests.ts';
import { upstreamReplies } from '../../../support/models/providers/upstream.ts';
import {
  registerPrimary, savePrimary, skipPrimary, keyHash, confirmCreation, confirmKeySave,
} from '../../../support/models/providers/primary.ts';
import { VerificationExample } from '../../../support/models/providers/examples.ts';

useProviderServices();

/** Verify that duplicate registrations are reconciled against the original command. */
async function createsConnection()
{
  await confirmCreation();
}
it('an owner creates a named connection and reconciles the original command', createsConnection);

/** Check key custody after registering a new connection. */
async function savesKeyOnce()
{
  await registerPrimary();
  await confirmKeySave();
}
it('saves the key once and clears transient input on acceptance without event disclosure',
  savesKeyOnce);

/** Compare the projected settings before and after replay. */
async function readsAndReplaysMetadata()
{
  await savePrimary();
  await runner.run(providers);
  const response = await request(HttpMethod.Read, '/api/org/providers/primary');
  assert.equal(response.statusCode, 200);
  const jsonCheck = expect(received(response));
  jsonCheck.toMatchObject({ rows: [{ providerId: ProviderExample.Primary, revision: 2,
    saved: { revision: 2, outcome: VerificationExample.Recorded }, enabledModels: [],
    status: VerificationExample.SavedWithoutCheck }] });
  await runner.run(providers);
  const before = await readProviders(pgDb(dbs.queue), 'acme', ProviderExample.Primary);
  await runner.rebuild(providers);
  const readProvidersCheck = expect(await readProviders(pgDb(dbs.queue), 'acme', ProviderExample.Primary));
  readProvidersCheck.toEqual(before);
}
it('reads separate safe facts and replays metadata without reading secrets',
  readsAndReplaysMetadata);

/** Keep an explicit skip distinct from a checked key and a model answer. */
async function skipsWithoutClaimingReady()
{
  await savePrimary();
  const input = { commandId: 'skip-primary', expectedRevision: 2, action: VerificationExample.Skip };
  const skipped = await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
  assert.equal(skipped.statusCode, 200);
  await runner.run(providers);
  const detail = await request(HttpMethod.Read, '/api/org/providers/primary');
  const jsonCheck = expect(received(detail));
  jsonCheck.toMatchObject({ rows: [{ status: VerificationExample.SavedWithoutCheck,
    modelAnswer: { revision: 2, outcome: VerificationExample.Skipped } }] });
}
it('records an explicit skipped test separately without ready or model-answer PASS',
  skipsWithoutClaimingReady);

/** Allow settings reads while an unrelated verification result is recorded. */
async function readsDuringVerification()
{
  await savePrimary();
  const originalQuery = database.query.bind(database);
  type RowData = Awaited<ReturnType<typeof database.query>>['rows'][number];

  /** Write a skipped check just after the provider list has been read. */
  async function queryDuringVerification<Row extends RowData,
    Args extends Parameters<typeof database.query>>(
    ...args: Args
  )
  {
    const rows = await originalQuery<Row>(args[0], args[1]);
    if (args[0].includes('FROM providers')) {
      const verification = { commandId: 'skip-during-detail', expectedRevision: 2,
        action: VerificationExample.Skip };
      const saved = await request(HttpMethod.Write, '/api/org/providers/primary/verify', verification);
      assert.equal(saved.statusCode, 200);
      const jsonCheck = expect(received(saved));
      jsonCheck.toMatchObject({ status: WorkStatus.Appended });
    }
    return rows;
  }
  database.query = queryDuringVerification;
  try {
    const detail = await request(HttpMethod.Read, '/api/org/providers/primary');
    assert.equal(detail.statusCode, 200, detail.body);
    const jsonCheck = expect(received(detail));
    jsonCheck.toMatchObject({ rows: [{ providerId: ProviderExample.Primary, revision: 2 }] });
  } finally {
    database.query = originalQuery;
  }
}
it('returns provider details when a harmless verification is saved during the database read',
  readsDuringVerification);

/** Load settings before applying the time limit to the permission check. */
async function readsAfterSlowDatabase()
{
  await savePrimary();
  const originalQuery = database.query.bind(database);
  const now = performance.now.bind(performance);
  const clock = vi.spyOn(performance, 'now');
  type RowData = Awaited<ReturnType<typeof database.query>>['rows'][number];

  /** Advance the clock after the provider query returns. */
  async function slowQuery<Row extends RowData, Args extends Parameters<typeof database.query>>(
    ...args: Args
  )
  {
    const rows = await originalQuery<Row>(args[0], args[1]);
    clock.mockReturnValue(now() + 2100);
    return rows;
  }
  database.query = slowQuery;
  try {
    const detail = await request(HttpMethod.Read, '/api/org/providers/primary');
    assert.equal(detail.statusCode, 200, detail.body);
    const jsonCheck = expect(received(detail));
    jsonCheck.toMatchObject({ rows: [{ providerId: ProviderExample.Primary, revision: 2 }] });
  } finally {
    database.query = originalQuery;
    clock.mockRestore();
  }
}
it('returns provider details when the database read takes more than two seconds',
  readsAfterSlowDatabase);

/** Refuse both the list and the detail request for a member without access. */
async function refusesMemberProviderReads()
{
  await savePrimary();
  for (const url of ['/api/org/providers', '/api/org/providers/primary']) {
    const response = await request(HttpMethod.Read, url, undefined, { sub: 'idp-bob' });
    assert.equal(response.statusCode, 403);
    const jsonCheck = expect(received(response));
    jsonCheck.toEqual({ status: ProviderExample.Refused });
  }
}
it('refuses provider lists and details to a non-admin member', refusesMemberProviderReads);

/** Forward the stored key and leave the previous decision to skip a paid call intact. */
async function checksThroughRealGateway()
{
  await skipPrimary();
  const checked = await request(HttpMethod.Write, '/api/org/providers/primary/verify',
    { commandId: 'reach-primary', expectedRevision: 2, action: ProviderExample.Reachability });
  assert.equal(checked.statusCode, 200);
  await runner.run(providers);
  const detail = await request(HttpMethod.Read, '/api/org/providers/primary');
  assert.equal(upstreamReplies.authorizationHash, keyHash('fixture-provider-key-never-in-events'));
  const jsonCheck = expect(received(detail));
  jsonCheck.toMatchObject({ rows: [{ status: VerificationExample.Connected,
    reachable: { revision: 2, outcome: ProviderExample.Pass },
      modelAnswer: { outcome: VerificationExample.Skipped } }] });
}
it('checks reachability through the real gateway separately from a model answer',
  checksThroughRealGateway);
