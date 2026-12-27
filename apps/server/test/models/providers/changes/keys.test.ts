/** @file Check competing key changes, lost replies, stale access and the credentials kept. */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';

import { parseEventByType } from '@opencrane/events/parse';
import { createLogger } from '@opencrane/observability';
import { providerSecretRef } from '@opencrane/models/providers';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { event } from '@opencrane/event-store/testing';
import { pgDb } from '@opencrane/projections/postgres';
import { providers } from '@opencrane/projections/providers';
import { rebuildProviderProjection } from '@opencrane/projections/provider-rebuild';
import { providerListSchema } from '@opencrane/protocol-models-providers/registry';

import {
  AccessRole, SharedEvent, WorkStatus, MessageField, HttpMethod,
} from '../../../conversations/examples.ts';
import { ProviderExample, BindingExample } from '../examples.ts';
import {
  nats, fga, dbs, database, runner, app, secretDirectory, secrets, auth, useProviderServices,
} from '../../../support/models/providers/installation.ts';
import { request, received, readProvider } from '../../../support/models/providers/requests.ts';
import { upstreamReplies } from '../../../support/models/providers/upstream.ts';
import {
  rotatePrimary, selectPrimaryModels, replacePrimaryKey, changePrimaryModels,
} from '../../../support/models/providers/primary.ts';
import { VerificationExample } from '../../../support/models/providers/examples.ts';

useProviderServices();

/** Require a listed model and a separate grant to use it. */
async function selectsRegistryModelsWithoutGrants()
{
  await rotatePrimary();
  const body = { action: VerificationExample.Models, commandId: 'select-models',
    providerId: ProviderExample.Primary,
    expectedRevision: 3, models: [BindingExample.Alternative, 'gpt-6.1-sol'] };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', body)).statusCode, 200);
  assert.equal((await auth.use('person', AccessRole.Owner, 'model',
    BindingExample.Alternative)).allowed, false);
  await runner.run(providers);
  const responseCheck = expect(await readProvider('/api/org/providers/primary'));
  responseCheck.toMatchObject({
    rows: [{ enabledModels: [BindingExample.Alternative, 'gpt-6.1-sol'] }],
    access: { grantsAvailable: true, reason: VerificationExample.GrantRoutes } });
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', { ...body,
    commandId: 'unknown-model', expectedRevision: 4, models: ['made-up'] })).statusCode, 403);
}
it('selects only registry models and never turns setup into a model grant',
  selectsRegistryModelsWithoutGrants);

/** Reject a submitted key reference that the Server did not create. */
async function rejectsReferenceWithoutCustody()
{
  const providerId = 'forged-reference';
  const created = { action: VerificationExample.Create, providerId, commandId: 'create-forged-reference',
    expectedRevision: 0, provider: ProviderExample.Service, name: 'Reference guard' };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', created)).statusCode, 200);
  for await (const row of nats.store.readStream(`provider-${providerId}`)) {
    await auth.handler.handle(row.event, pgDb(dbs.queue));
  }
  const before = await nats.store.head();
  const secretRef = providerSecretRef('acme', providerId, 'forged-key');
  const command = { action: VerificationExample.Key, providerId, commandId: 'forged-key',
    expectedRevision: 1, secretRef };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', command)).statusCode, 400);
  assert.equal(await nats.store.head(), before);
}
it('rejects a caller-supplied secret reference without claiming key custody',
  rejectsReferenceWithoutCustody);

/** Ignore claimed roles and require a valid session, organisation and origin. */
async function deniesUntrustedRequests()
{
  const before = await nats.store.head();
  const body = { action: VerificationExample.Create, commandId: 'denied-create', providerId: 'denied',
    expectedRevision: 0, provider: ProviderExample.Service, name: 'Denied' };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', body,
    { sub: 'idp-bob' })).statusCode, 403);
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', body,
    { orgId: 'foreign' })).statusCode, 403);
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', body,
    { origin: 'https://forged.test' })).statusCode, 403);
  assert.equal((await app.inject({ method: HttpMethod.Read, url: '/api/org/providers' })).statusCode, 401);
  assert.equal((await request(HttpMethod.Write, '/api/org/providers', { ...body,
    providerId: '*' })).statusCode, 400);
  assert.equal(await nats.store.head(), before);
}
it('ignores claimed roles and refuses member, foreign silo, forged Origin and missing sessions',
  deniesUntrustedRequests);

/** Keep credentials private when the event store or OpenFGA cannot answer. */
async function deniesUnavailableAuthority()
{
  await selectPrimaryModels();
  const original = nats.store.readStream.bind(nats.store);

  /** Fail the authority read at the point at which permission must be proved. */
  async function* unavailable(...args: Parameters<typeof original>)
  {
    if (args[0] === VerificationExample.OwnerStream)
      throw new Error('fixture unavailable');
    yield* original(...args);
  }
  const reader = vi.spyOn(nats.store, 'readStream');
  reader.mockImplementation(unavailable);
  const before = upstreamReplies.calls;
  try {
    assert.equal((await request(HttpMethod.Read, '/api/org/providers')).statusCode, 503);
  } finally {
    reader.mockRestore();
  }
  assert.equal(upstreamReplies.calls, before);
  await fga.pause();
  try {
    assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/key',
      { commandId: 'iam-down', expectedRevision: 4, key: 'fixture-key' })).statusCode, 503);
  } finally { await fga.resume(); }
}
it('fails closed for unavailable event authority and IAM', deniesUnavailableAuthority);

/** A database rejection must disclose neither its reason nor the provider list. */
async function hidesRejectedRead()
{
  const query = vi.spyOn(database, 'query');
  const detail = Symbol('private projection failure');
  query.mockRejectedValueOnce(detail);
  try {
    const response = await request(HttpMethod.Read, '/api/org/providers');
    assert.equal(query.mock.calls.length, 1);
    assert.equal(response.statusCode, 503);
    assert.equal(response.headers['cache-control'], 'no-store');
    const unavailable = 'unavailable';
    const expected = { status: unavailable };
    assert.deepStrictEqual(received(response), expected);
  } finally {
    query.mockRestore();
  }
}
it('keeps a non-Error rejection private when the provider list is unavailable', hidesRejectedRead);

/** Keep the credential and the storage error out of the reply. */
async function refusesSecretFailure()
{
  await selectPrimaryModels();
  const before = await nats.store.head();
  const save = vi.spyOn(secrets, 'save');
  save.mockRejectedValue(new Error('fixture-secret-failure'));
  try {
    const response = await request(HttpMethod.Write, '/api/org/providers/primary/key',
      { commandId: 'secret-down', expectedRevision: 4, key: 'fixture-rejected-key' });
    assert.equal(response.statusCode, 503);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('fixture-rejected-key');
    const bodyCheckAgain = expect(response.body);
    bodyCheckAgain.not.toContain('fixture-secret-failure');
  } finally {
    save.mockRestore();
  }
  assert.equal(await nats.store.head(), before);
}
it('secret-store failure accepts no key change and discloses no key or upstream error',
  refusesSecretFailure);

/** Recover the first save without storing another secret. */
async function reconcilesLostSaveReply()
{
  await selectPrimaryModels();
  const append = nats.store.append.bind(nats.store);

  /** Save the event and report a lost reply to the original caller. */
  async function loseReply(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    return { status: BindingExample.Unavailable, cause: new Error('fixture-lost-reply'), result };
  }
  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(loseReply);
  const input = { commandId: 'lost-key-reply', expectedRevision: 4, key: 'fixture-lost-key' };
  try {
    assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/key', input)).statusCode, 503);
  } finally {
    writer.mockRestore();
  }
  const status = await request(HttpMethod.Read, '/api/org/providers/primary/changes/lost-key-reply');
  const jsonCheck = expect(received(status));
  jsonCheck.toMatchObject({ status: WorkStatus.Appended, revision: 5 });
  const before = await nats.store.head();
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/key', input)).statusCode, 200);
  assert.equal(await nats.store.head(), before);
  const configuration = await readFile(`${secretDirectory}/gateway.json`, 'utf8');
  const configurationCheck = expect(configuration);
  configurationCheck.not.toContain('fixture-lost-key');
}
it('lost save acknowledgement reconciles the original change without another secret or event',
  reconcilesLostSaveReply);

/** Rebuild the settings and access grants without contacting the model service. */
async function reconstructsWithoutExternalCalls()
{
  await replacePrimaryKey();
  await runner.run(providers);
  const before = await request(HttpMethod.Read, '/api/org/providers');
  const count = upstreamReplies.calls;
  await rebuildProviderProjection(pgDb(dbs.queue), nats.reader,
    createLogger('provider-rebuild', { level: 'silent' }), { verify: true });
  const after = await request(HttpMethod.Read, '/api/org/providers');
  const responseCheck = expect(providerListSchema.parse(after.json()).rows);
  responseCheck.toEqual(providerListSchema.parse(before.json()).rows);
  const rebuilt = await rebuildMembers(fga.apiUrl, 'acme', nats.reader,
    { verifyAgainst: auth.binding });
  assert.equal((await rebuilt.provider(AccessRole.Owner, ProviderExample.Primary, 'manage')).allowed, true);
  assert.equal((await rebuilt.provider('bob', ProviderExample.Primary, 'manage')).allowed, false);
  assert.equal(upstreamReplies.calls, count);
}
it('rebuilds the same metadata and OpenFGA relations with zero verification calls',
  reconstructsWithoutExternalCalls);

/** Remove the orphan credential when a competing model edit wins. */
async function cleansRejectedSecret()
{
  await replacePrimaryKey();
  const originalAppend = nats.store.append.bind(nats.store);

  /** Change the saved model list between custody of the new key and its conditional save. */
  async function refuseKeyAppend(command: Parameters<typeof originalAppend>[0])
  {
    const parsed = parseEventByType(command.event);
    if (!parsed.success) {
      throw new Error('Invalid fixture event');
    }
    if (parsed.event.commandId === VerificationExample.OrphanKey) {
      const selection = { action: VerificationExample.Models, commandId: 'orphan-key-config',
        providerId: ProviderExample.Primary, expectedRevision: 5, models: [BindingExample.Alternative] };
      assert.equal((await request(HttpMethod.Write, '/api/org/providers', selection)).statusCode, 200);
    }
    return originalAppend(command);
  }
  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(refuseKeyAppend);
  try {
    const input = { commandId: VerificationExample.OrphanKey, expectedRevision: 5, key: 'fixture-orphan' };
    assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/key', input)).statusCode, 409);
    const reference = providerSecretRef('acme', ProviderExample.Primary, VerificationExample.OrphanKey);
    const discarded = expect(secrets.read(reference));
    await discarded.rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    writer.mockRestore();
  }
}
it('a rejected key append deletes its orphan secret without deleting an accepted key',
  cleansRejectedSecret);

/** Keep the key needed by a concurrent retry even if the first attempt fails. */
async function retainsSecretForInflightRetry()
{
  await changePrimaryModels();
  const input = { commandId: 'concurrent-key-cleanup', expectedRevision: 6,
    key: 'fixture-concurrent-key' };
  const originalAppend = nats.store.append.bind(nats.store);
  const firstStarted = Promise.withResolvers<void>();
  const secondStarted = Promise.withResolvers<void>();
  const finishFirst = Promise.withResolvers<void>();
  const finishSecond = Promise.withResolvers<void>();
  let appendCount = 0;

  /** Hold the first append until its retry has taken custody of the same secret. */
  async function pauseKeyAppend(command: Parameters<typeof originalAppend>[0])
  {
    const parsed = parseEventByType(command.event);
    if (!parsed.success) {
      throw new Error('Invalid fixture event');
    }
    if (parsed.event.commandId === input.commandId) {
      appendCount += 1;
      if (appendCount === 1) {
        firstStarted.resolve();
        await finishFirst.promise;
      } else if (appendCount === 2) {
        secondStarted.resolve();
        await finishSecond.promise;
      }
    }
    return originalAppend(command);
  }
  const writer = vi.spyOn(nats.store, 'append');
  writer.mockImplementation(pauseKeyAppend);
  const first = request(HttpMethod.Write, '/api/org/providers/primary/key', input);
  let second: ReturnType<typeof request> | undefined;
  try {
    await firstStarted.promise;
    const skip = { commandId: 'concurrent-key-skip', expectedRevision: 6, action: VerificationExample.Skip };
    assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify',
      skip)).statusCode, 200);
    second = request(HttpMethod.Write, '/api/org/providers/primary/key', input);
    await secondStarted.promise;
    finishFirst.resolve();
    assert.equal((await first).statusCode, 409);
    finishSecond.resolve();
    assert.equal((await second).statusCode, 200);
    const reference = providerSecretRef('acme', ProviderExample.Primary, input.commandId);
    assert.equal(await secrets.read(reference), input.key);
  } finally {
    finishFirst.resolve();
    finishSecond.resolve();
    await first;
    if (second) {
      await second;
    }
    writer.mockRestore();
  }
}
it('a refused save cannot delete the secret of an in-flight retry', retainsSecretForInflightRetry);

/** Remove permission as soon as the demotion is saved. */
async function deniesRevokedRoleBeforeIamCatchesUp()
{
  await selectPrimaryModels();
  const row = { ...event('provider-revoked-owner', VerificationExample.OwnerStream,
    SharedEvent.MemberRoleChanged),
    silo: 'acme', correlation: {},
    principal: { kind: MessageField.Human, id: AccessRole.Owner },
    data: { memberId: AccessRole.Owner, previousRole: AccessRole.Owner,
      newRole: AccessRole.Member, changedBy: AccessRole.Owner } };
  await nats.store.append({ event: row, expectedSequence: await nats.store.head(VerificationExample.OwnerStream) });
  const before = upstreamReplies.calls;
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/key',
    { commandId: 'revoked-key', expectedRevision: 4, key: 'fixture-key' })).statusCode, 403);
  assert.equal((await request(HttpMethod.Read, '/api/org/providers')).statusCode, 403);
  assert.equal(upstreamReplies.calls, before);
}
it('revoked role denies reads and key rotation before the IAM projection catches up',
  deniesRevokedRoleBeforeIamCatchesUp);
