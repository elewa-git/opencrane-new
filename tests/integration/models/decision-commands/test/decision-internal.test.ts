import nodeAssert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { setImmediate } from 'node:timers/promises';

import { assert, expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { sha256HexOfJson } from '@opencrane/events-digest';
import { commandRoutes } from '@opencrane/models-gateway-service-commands';
import { fixture } from '@opencrane/models-runtime-fixture';
import { send } from '@opencrane/models-requests-fixture/request';
import { testSpending } from '@opencrane/models-requests-fixture/spending';
import { listen } from '@opencrane/models-requests-fixture/decision';

// Spell out the public reply independently of the spending contracts.
const budgetExample = { Organisation: 'global', Refused: 'refused' } as const;
const refusal = { status: budgetExample.Refused };

/** Refuse malformed event references before the budget actor sees them. */
async function expectRecordedRefusal(response: Response)
{
  expect(response.status).toBe(403);
  expect(response.headers.get('x-opencrane-decision')).toBe('refused');
  const requestId = response.headers.get('x-request-id');
  expect(requestId).toBeTruthy();
  const expected = { requestId, error: 'Request refused or decision service unavailable' };
  expect(await response.json()).toStrictEqual(expected);
}

/** Only the saved event can specify a charge. A caller supplies exactly one reference. */
async function rejectsInvalidReferences(payment: string, loss: string)
{
  const tooLong = 'x'.repeat(301);
  const eventId = 'event-1';
  const permitId = 'permit-1';
  const subject = 'computer-1';
  const method = 'POST';
  const invalidPayments = [
    JSON.stringify({ permitId, eventId: tooLong }),
    JSON.stringify({ permitId: 'not:a:permit', eventId }),
    JSON.stringify({ permitId, eventId, amountCents: 1 }),
    '{"permitId":"permit-1","eventId":"event-1","eventId":"event-2"}',
  ];
  const invalidLosses = [
    JSON.stringify({ subject, eventId: tooLong }),
    JSON.stringify({ subject: tooLong, eventId }),
    JSON.stringify({ subject, eventId, amountCents: 1 }),
    JSON.stringify({ subject }),
  ];
  for (const body of invalidPayments)
    await expectRecordedRefusal(await fetch(payment, { method, body }));
  for (const body of invalidLosses)
    await expectRecordedRefusal(await fetch(loss, { method, body }));
}

/** Leave unrelated requests to the remaining routes without reading their bodies. */
async function checksUnmatchedReference(url: string, body: string)
{
  const wrongMethod = await fetch(url);
  expect(wrongMethod.status).toBe(404);
  expect(await wrongMethod.text()).toBe('');
  const query = await fetch(url + '?extra=1', { method: 'POST', body });
  expect(query.status).toBe(404);
  expect(await query.text()).toBe('');
}

/** Exercise the HTTP listener with the actor's two recorded-event calls held at their boundary. */
async function forwardsRecordedEvents()
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup), 30_000);
  const lost = vi.spyOn(setup.actor, 'computerLostRecorded');
  const settle = vi.spyOn(setup.actor, 'settleRecorded');
  onTestFinished(lost.mockRestore.bind(lost));
  onTestFinished(settle.mockRestore.bind(settle));
  lost.mockResolvedValue(undefined);
  settle.mockResolvedValue(undefined);
  const method = 'POST';
  const base = setup.budgetUrl;
  const loss = base + '/computer-lost';
  const payment = base + '/settle';
  const eventId = 'event:'.padEnd(300, '0');
  const permitId = 'permit'.padEnd(200, '-');
  const subject = 'computer-'.padEnd(300, 'x');

  const body = JSON.stringify({ permitId, eventId });
  const computer = JSON.stringify({ subject, eventId });
  const wrong = JSON.stringify({ permitId: permitId + '-', eventId });
  const extra = JSON.stringify({ eventId, subject, permitId });
  const approver = setup.options.decisionUrl;
  const reference = { method, body };
  const lostComputer = { method, body: computer };
  const wrongService = await fetch(approver + '/settle', reference);
  const wrongLoss = await fetch(approver + '/computer-lost', lostComputer);
  assert.strictEqual(wrongService.status, 404);
  assert.strictEqual(wrongLoss.status, 404);
  await rejectsInvalidReferences(payment, loss);
  await checksUnmatchedReference(payment, body);
  await checksUnmatchedReference(loss, computer);
  await expectRecordedRefusal(await fetch(payment, { method, body: wrong }));
  await expectRecordedRefusal(await fetch(payment, { method, body: extra }));
  await expectRecordedRefusal(await fetch(loss, { method, body: extra }));
  expect(lost).not.toHaveBeenCalled();
  expect(settle).not.toHaveBeenCalled();

  const applied = await fetch(loss, { method, body: computer });
  expect(applied.status).toBe(200);
  expect(await applied.text()).toBe('{}');
  expect(lost).toHaveBeenCalledExactlyOnceWith(subject, eventId);
  expect(settle).not.toHaveBeenCalled();

  const settled = await fetch(payment, { method, body });
  expect(settled.status).toBe(200);
  expect(await settled.text()).toBe('{}');
  expect(settle).toHaveBeenCalledExactlyOnceWith(permitId, eventId);
  expect(lost).toHaveBeenCalledTimes(1);
  expect(setup.providerRequests()).toHaveLength(0);
}

/** Keep key discovery, unsigned budget refusals and failed tool dispatches distinct. */
async function checksPrivateRoutes()
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup), 30_000);
  const base = setup.options.decisionUrl;
  const keys = await fetch(base + '/jwks.json');
  expect(keys.status).toBe(200);
  expect(await keys.json()).toStrictEqual(setup.identity.jwks);

  const method = 'POST';
  const body = '{}';
  const wrongMethod = await fetch(base + '/jwks.json', { method, body });
  expect(wrongMethod.status).toBe(404);
  expect(await wrongMethod.text()).toBe('');
  const budget = await fetch(setup.commandUrl + '/budgets', { method, body });
  expect(budget.status).toBe(403);
  expect(await budget.json()).toStrictEqual(refusal);
  const path = '/dispatch/mcp/fixture/installed';
  const request = { method, body };
  const wrongPort = await fetch(base + path, request);
  assert.equal(wrongPort.status, 404);
  assert.isFalse(wrongPort.headers.has('x-opencrane-decision'));
  assert.isFalse(wrongPort.headers.has('x-request-id'));
  const dispatch = await fetch(setup.options.dispatchUrl + path, request);
  expect(dispatch.status).toBe(403);
  expect(dispatch.headers.get('x-opencrane-decision')).toBe('refused');
  expect(dispatch.headers.has('x-request-id')).toBe(false);
  expect(await dispatch.text()).toBe('{}');
  expect(setup.providerRequests()).toHaveLength(0);
}

it('passes exact recorded event references to the right actor operation', forwardsRecordedEvents);
it('keeps key, budget and tool responses separate on private routes', checksPrivateRoutes);

/** Authenticate the original command, including fields that the budget contract will reject. */
async function checksBudgetSignature()
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup), 30_000);
  const configure = vi.spyOn(setup.actor, 'configure');
  onTestFinished(configure.mockRestore.bind(configure));
  const command = {
    commandId: 'budget-change', expectedSequence: 0,
    scope: budgetExample.Organisation, ceilingCents: 200,
  };
  const extra = { unexpected: true, ...command };
  const signed = { silo: 'test', memberId: 'alice', commandDigest: sha256HexOfJson(extra) };
  const token = await setup.tokens.budget(signed);
  const headers = { authorization: 'Bearer ' + token.value };
  const url = setup.commandUrl + '/budgets';

  /** Return the public refusal without exposing the signature or the command. */
  async function refused(body: string, status: number)
  {
    const response = await fetch(url, { method: 'POST', headers, body });
    expect(response.status).toBe(status);
    expect(await response.json()).toStrictEqual(refusal);
  }

  await refused(JSON.stringify(extra), 400);
  const reordered = { ...command, unexpected: true };
  await refused(JSON.stringify(reordered), 403);
  const changed = { ...extra, anotherField: true };
  await refused(JSON.stringify(changed), 403);
  // The request reader rejects reserved keys before the signature can be checked.
  const reserved = { ...extra, ['__proto__']: 'untrusted' };
  await refused(JSON.stringify(reserved), 503);
  await refused('{"constructor":"reserved"}', 503);
  await refused(JSON.stringify(command), 403);
  await refused('1e400', 403);
  await refused('[]', 403);
  await refused('null', 403);
  expect(configure).not.toHaveBeenCalled();
}

it('checks the budget signature before interpreting any fields', checksBudgetSignature);

const failures = [
  { value: 'private budget failure', code: 503 },
  { value: new z.ZodError([]), code: 400 },
];

/** Keep an unexpected thrown value out of the public response to an authenticated change. */
async function refusesUnexpectedBudgetFailure(failure: typeof failures[number])
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup), 30_000);
  const configure = vi.spyOn(setup.actor, 'configure');
  onTestFinished(configure.mockRestore.bind(configure));
  configure.mockRejectedValueOnce(failure.value);

  const command = {
    commandId: 'budget-failure',
    expectedSequence: 0,
    scope: budgetExample.Organisation,
    ceilingCents: 200,
  };
  const signed = { silo: 'test', memberId: 'alice', commandDigest: sha256HexOfJson(command) };
  const token = await setup.tokens.budget(signed);
  const headers = { authorization: 'Bearer ' + token.value };
  const request = { method: 'POST', headers, body: JSON.stringify(command) };
  const response = await fetch(setup.commandUrl + '/budgets', request);

  assert.strictEqual(configure.mock.calls.length, 1);
  assert.strictEqual(response.status, failure.code);
  const body = await response.text();
  assert.strictEqual(body, '{"status":"refused"}');
}

const refusedChanges = it.each(failures);
refusedChanges('returns $code without disclosing the budget failure', refusesUnexpectedBudgetFailure);

/** Reject signed service commands at Approver before processing a token or body. */
async function keepsCommandsOffApprover()
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup), 30_000);
  const paths = ['/providers/verify', '/personal-plan', '/budgets', '/child-start'];
  const request = { method: 'POST', body: '{}' };
  const statuses: number[] = [];
  for (const path of paths)
  {
    const response = await fetch(setup.options.decisionUrl + path, request);
    statuses.push(response.status);
    assert.isFalse(response.headers.has('x-provider-key'));
    await response.body?.cancel();
  }
  assert.deepEqual(statuses, [404, 404, 404, 404]);
  assert.isEmpty(setup.providerRequests());
}

it('keeps signed service commands off Approver', keepsCommandsOffApprover);

/** Keep decisions, keys, tool dispatch and recovery off the service command socket. */
async function rejectsOtherServices()
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup), 30_000);
  const paths = [
    '/authorize', '/authorize/providers/openai/test', '/dispatch/mcp/fixture/installed',
    '/settle', '/computer-lost', '/maintenance/prepare',
  ];
  const request = { method: 'POST', body: '{}' };
  for (const path of paths)
  {
    const response = await fetch(setup.commandUrl + path, request);
    assert.equal(response.status, 404, path);
    assert.isFalse(response.headers.has('x-provider-key'));
    await response.body?.cancel();
  }
  const keys = await fetch(setup.commandUrl + '/jwks.json');
  assert.equal(keys.status, 404);
  await keys.body?.cancel();

  const budget = testSpending(setup.actor, setup.identity, setup.binding);
  const handlers = { budget };
  const routes = commandRoutes(setup.actor, setup.identity, setup.binding, undefined, handlers);
  const owners = Reflect.ownKeys(routes);
  assert.sameMembers(owners, ['budget', 'verifyProvider', 'personalPlan', 'childStart']);
  const verification = await listen(routes.verifyProvider);
  onTestFinished(verification.close);
  const key = await fetch(verification.url + '/authorize/providers/openai/test', request);
  assert.equal(key.status, 404);
  assert.isFalse(key.headers.has('x-provider-key'));
  await key.body?.cancel();
  assert.isEmpty(setup.providerRequests());
}

it('keeps permission and dispatch routes off the command port', rejectsOtherServices);

/** Do not let a command complete the test before it finishes its work. */
async function waitsForCommand()
{
  let finished = false;

  async function handle(_request: IncomingMessage, response: ServerResponse)
  {
    response.end('reply');
    await setImmediate();
    finished = true;
  }

  const headers = {};
  const result = await send(handle, '/command', headers, '');
  assert.equal(result.body, 'reply');
  assert.isTrue(finished);
}

it('waits for a private command to finish after its reply', waitsForCommand);

/** Surface the original rejected promise when the command has no HTTP reply. */
async function reportsFailedCommand()
{
  const failure = new Error('Private command failed');

  async function handle(): Promise<void>
  {
    await setImmediate();
    throw failure;
  }

  const headers = {};
  const result = send(handle, '/command', headers, '');
  await nodeAssert.rejects(result, failure);
  const server = await listen(handle);
  try
  {
    const response = await fetch(server.url);
    assert.equal(response.status, 500);
    assert.equal(await response.text(), '');
  }
  finally
  {
    await nodeAssert.rejects(server.close(), failure);
  }
}

it('surfaces a rejected private command in memory and at socket shutdown', reportsFailedCommand);

/** Keep a command alive after the reply and wait for its final work before releasing the test. */
async function waitsOnShutdown()
{
  const release = Promise.withResolvers<void>();
  let finished = false;

  async function handle(_request: IncomingMessage, response: ServerResponse)
  {
    response.end('ok');
    await release.promise;
    finished = true;
  }

  const server = await listen(handle);
  try
  {
    const response = await fetch(server.url);
    assert.equal(await response.text(), 'ok');
    const closing = server.close();
    release.resolve();
    await closing;
    assert.isTrue(finished);
  }
  finally
  {
    release.resolve();
    await server.close();
  }
}

it('drains private commands after replying and closes the socket once', waitsOnShutdown);
