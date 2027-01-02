import { randomUUID } from 'node:crypto';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import { addonRequests } from '@opencrane/projections-tools-addons';
import { isToolReviewCurrent } from '@opencrane/projections-tools-policy';
import { addonRequestResultSchema, addonRequestsSchema } from '@opencrane/protocol-tools-addons';
import { decideAddon, requestAddon } from '@opencrane/tools-addons';
import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';
import { expect, it, onTestFinished, vi } from 'vitest';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { envelope } from '@opencrane/event-store/model-event';
import { addonRequestFixture, addonRequestHeaders, addonSessionHeaders }
  from '../../support/tools/addon-requests.ts';

/** Read the checked rows and reviewed tool choices returned by Server. */
function readList(reply: LightMyRequestResponse)
{
  return addonRequestsSchema.parse(reply.json());
}

/** Reject private fields even in a failed command reply. */
function readResult(reply: LightMyRequestResponse)
{
  return addonRequestResultSchema.parse(reply.json());
}

/** Keep both outcomes and each list private when the projection is rebuilt. */
async function requestJourney()
{
  const { setup, project, submit, decide, list } = await addonRequestFixture();
  const { reply, payload } = await submit('alice');
  expect(reply.statusCode, reply.body).toBe(201);
  expect(readResult(reply)).toEqual({ status: 'appended' });
  const subject = `addon-${payload.requestId}`;
  const position = await setup.nats.store.head(subject);
  const saved = await readEventAt(setup.nats.store, subject, position, performance.now() + 10_000);
  expect(saved?.event).toMatchObject({ type: 'addon.requested',
    principal: { kind: 'human', id: 'alice' }, data: { ...payload, requestedBy: 'alice' } });
  const forbidden = await decide('bob', payload.requestId,
    { outcome: 'declined', reason: 'No thanks' });
  expect(forbidden.statusCode, forbidden.body).toBe(403);
  expect(readResult(forbidden)).toMatchObject({ reason: 'admin_required' });
  expect(await setup.nats.store.head(subject)).toBe(position);
  const second = await submit('alice', { name: ' Stock ' });
  expect(second.reply.statusCode).toBe(201);
  await project();
  const own = await list('alice');
  expect(own.headers['cache-control']).toBe('no-store');
  expect(readList(own).rows).toHaveLength(2);
  expect(readList(await list('bob')).rows).toEqual([]);
  expect((await list('bob', true)).statusCode).toBe(403);
  const queue = await list('admin', true);
  expect(readList(queue).rows[0]).toMatchObject({ requesterName: 'alice',
    decision: null });
  const unreviewed = await decide('admin', payload.requestId,
    { outcome: 'added', serverId: setup.serverId });
  expect(unreviewed.statusCode).toBe(409);
  expect(readResult(unreviewed)).toMatchObject({ status: 'unreviewed_tool' });
  await setup.review('none');
  await setup.project();
  const added = await decide('admin', payload.requestId,
    { outcome: 'added', serverId: setup.serverId });
  expect(added.statusCode, added.body).toBe(200);
  expect(readResult(added)).toEqual({ status: 'appended' });
  const declined = await decide('admin', second.payload.requestId,
    { outcome: 'declined', reason: ' Already provided by Calendar ' });
  expect(declined.statusCode, declined.body).toBe(200);
  const duplicate = await decide('admin', payload.requestId,
    { outcome: 'declined', reason: 'Changed my mind' });
  expect(duplicate.statusCode).toBe(409);
  expect(readResult(duplicate)).toEqual({ status: 'conflict' });
  await project();
  const outcomes = readList(await list('alice')).rows;
  expect(outcomes).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'Calendar',
      decision: { outcome: 'added', serverId: setup.serverId } }),
    expect.objectContaining({ name: 'Stock',
      decision: { outcome: 'declined', reason: 'Already provided by Calendar' } }),
  ]));
  await addonRequests.drop(setup.db);
  await addonRequests.create(setup.db);
  await setup.db.query('DELETE FROM projection_events WHERE projection = $1', [addonRequests.name]);
  await setup.db.query('DELETE FROM projection_checkpoints WHERE name = $1', [addonRequests.name]);
  await project();
  expect(readList(await list('alice')).rows).toEqual(outcomes);
}

it('records private requests, checks admin decisions and replays both outcomes',
  requestJourney, 120_000);

/** Reject forged identities, invalid text and cross-site requests. */
async function refusedInput()
{
  const { app, submit, decide, list } = await addonRequestFixture();
  expect((await app.inject({ url: '/api/my/addon-requests' })).statusCode).toBe(401);
  const wrongOrg = await app.inject({ url: '/api/my/addon-requests',
    headers: addonSessionHeaders('alice', 'foreign') });
  expect(wrongOrg.statusCode).toBe(403);
  expect((await submit('missing')).reply.statusCode).toBe(403);
  expect((await submit('alice', { requestedBy: 'bob' })).reply.statusCode).toBe(400);
  expect((await submit('alice', { purpose: ' ' })).reply.statusCode).toBe(400);
  expect((await submit('alice', { purpose: '\u0000' })).reply.statusCode).toBe(400);
  expect((await submit('alice', { name: '\ud800' })).reply.statusCode).toBe(400);
  expect((await submit('alice', { link: 'javascript:alert(1)' })).reply.statusCode).toBe(400);
  const wrongOrigin = await app.inject({ method: 'POST', url: '/api/my/addon-requests',
    headers: { ...addonRequestHeaders('alice'), origin: 'https://foreign.example.test' },
    payload: { requestId: randomUUID(), name: 'Calendar', purpose: 'Plan my week' } });
  expect(wrongOrigin.statusCode).toBe(403);
  const privateQuery = await app.inject({ url: '/api/my/addon-requests?memberId=alice',
    headers: addonRequestHeaders('bob') });
  expect(privateQuery.statusCode).toBe(400);
  const { payload } = await submit('alice');
  const blank = await decide('admin', payload.requestId, { outcome: 'declined', reason: ' ' });
  expect(blank.statusCode).toBe(400);
  expect(readResult(blank)).toEqual({ status: 'refused', reason: 'invalid_input' });
  const unsafeReason = { outcome: 'declined', reason: '\u0000' } as const;
  expect((await decide('admin', payload.requestId, unsafeReason)).statusCode).toBe(400);
  expect(readList(await list('bob')).rows).toEqual([]);
}

it('refuses forged owners, unsafe input, foreign origins and private-list filters',
  refusedInput, 120_000);

/** Check that invalid fields cannot hide a refusal for missing access. */
async function checksMembershipFirst()
{
  const { submit, decide } = await addonRequestFixture();
  const missing = await submit('missing', { purpose: ' ' });
  expect(missing.reply.statusCode).toBe(403);
  expect(readResult(missing.reply)).toEqual({ status: 'refused', reason: 'access_required' });

  const blank = { outcome: 'declined', reason: ' ' } as const;
  const forbidden = await decide('bob', 'invalid-id', blank);
  expect(forbidden.statusCode).toBe(403);
  expect(readResult(forbidden)).toEqual({ status: 'refused', reason: 'admin_required' });
  const invalid = await decide('admin', 'invalid-id', blank);
  expect(invalid.statusCode).toBe(400);
  expect(readResult(invalid)).toEqual({ status: 'refused', reason: 'invalid_input' });
}

it('checks the current role before command fields and the decision path',
  checksMembershipFirst, 120_000);

/** Exercise the same checks without going through the HTTP handlers. */
async function checksDirectCommands()
{
  const { setup } = await addonRequestFixture();
  const store = setup.nats.store;
  const requestId = randomUUID();
  const subject = `addon-${requestId}`;
  const before = await store.head(subject);
  const invalid = { requestId, purpose: 'Plan the week', name: ' ' };
  const submit = requestAddon(store, setup.binding, 'alice', invalid);
  await expect(submit).rejects.toBeInstanceOf(z.ZodError);
  const decision = { outcome: 'declined', reason: ' ' } as const;
  const decline = decideAddon(store, setup.binding, 'admin', requestId, decision);
  await expect(decline).rejects.toBeInstanceOf(z.ZodError);
  expect(await store.head(subject)).toBe(before);
}

it('checks direct calls before looking up a request or writing a change',
  checksDirectCommands, 120_000);

/** Keep the request open when the approved tool changes during the save. */
async function changedReviewBeforeAppend()
{
  const { setup, submit, decide, project, list } = await addonRequestFixture();
  const { reply, payload } = await submit('alice');
  expect(reply.statusCode, reply.body).toBe(201);
  await setup.review('none');
  const policy = await readToolPolicy(setup.nats.store, 'test', setup.serverId);
  expect(isToolReviewCurrent(policy)).toBe(true);
  expect(readResult(reply)).toEqual({ status: 'appended' });
  const subject = `addon-${payload.requestId}`;
  const position = await setup.nats.store.head(subject);
  const changed = envelope('test', `mcp-${setup.serverId}`, 'mcp.tools_changed', {
    serverId: setup.serverId,
    previousSchemaDigest: policy.catalogue!.schemaDigest,
    newSchemaDigest: 'd'.repeat(64),
  });
  const append = setup.nats.store.append.bind(setup.nats.store);
  let appendResult: AppendResult | undefined;
  /** Change the tool after the eligibility check but before saving. */
  async function changeReviewThenAppend(command: AppendCommand) {
    expect(command.event).toMatchObject({ type: 'addon.decided', subject });
    // Change the tool after Tools accepts the review, before the real append.
    await setup.nats.seed([changed]);
    appendResult = await append(command);
    return appendResult;
  }
  const appendSpy = vi.spyOn(setup.nats.store, 'append');
  /** Return the store to normal after this test. */
  function restoreAppend() {
    appendSpy.mockRestore();
  }
  onTestFinished(restoreAppend);
  appendSpy.mockImplementationOnce(changeReviewThenAppend);
  const decision = { outcome: 'added', serverId: setup.serverId } as const;
  const refused = await decide('admin', payload.requestId, decision);
  expect(refused.statusCode, refused.body).toBe(503);
  expect(readResult(refused)).toEqual({ status: 'unavailable' });
  expect(appendResult).toMatchObject({ status: 'unavailable',
    cause: new Error('Reviewed tool changed') });
  expect(await setup.nats.store.head(subject)).toBe(position);
  await project();
  const response = await list('alice');
  const requests = readList(response);
  expect(requests.rows).toHaveLength(1);
  expect(requests.rows[0]?.decision).toBeNull();
}

it('refuses an added decision when the accepted tool review changes before append',
  changedReviewBeforeAppend, 120_000);
