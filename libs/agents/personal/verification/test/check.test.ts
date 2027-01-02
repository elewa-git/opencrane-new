/** @file Pin the personal verification request and prove the agent never repeats an attempt. */

import assert from 'node:assert/strict';
import { it, vi } from 'vitest';

import { requestIdentity } from '../src/check.ts';
import type { IdentityGateway } from '../src/check.types.ts';

const reviewedTool = 'who_am_i';
const verifiedSubject = 'test-account:77';

/** Expect exactly the reviewed tool name and empty arguments in the one Gateway request. */
async function checksIdentity()
{
  const gateway = vi.fn<IdentityGateway>();
  gateway.mockResolvedValue(verifiedSubject);
  const subject = await requestIdentity(reviewedTool, gateway);
  assert.equal(subject, verifiedSubject);
  const expected = { name: 'who_am_i', arguments: {} };
  assert.deepEqual(gateway.mock.calls, [[expected]]);
  const request = gateway.mock.calls[0]?.[0];
  assert.ok(request);
  assert.ok(Object.isFrozen(request));
  assert.ok(Object.isFrozen(request.arguments));
}
it('sends one fixed identity request and returns only the verified subject', checksIdentity);

/** Keep the previous attempt failed even if another call would succeed. */
async function stopsAfterFailure()
{
  const gateway = vi.fn<IdentityGateway>();
  const failure = new Error('Gateway refused verification');
  gateway.mockRejectedValueOnce(failure);
  gateway.mockResolvedValue(verifiedSubject);
  await assert.rejects(requestIdentity(reviewedTool, gateway), failure);
  assert.equal(gateway.mock.calls.length, 1);
}
it('does not retry a refused Gateway request', stopsAfterFailure);

/** Do not let an unrecognised tool name reach the Gateway callback. */
async function refusesInvalidName(name: string)
{
  const gateway = vi.fn<IdentityGateway>();
  gateway.mockResolvedValue(verifiedSubject);
  await assert.rejects(requestIdentity(name, gateway));
  assert.equal(gateway.mock.calls.length, 0);
}
const invalidNames = ['', 'a b', 'https://tool.invalid', '__proto__', 'constructor', 'x'.repeat(129)];
it.each(invalidNames)('refuses an invalid tool name before dispatch (%s)', refusesInvalidName);

/** Pass every accepted name verbatim and create fresh arguments for each authorisation. */
async function keepsReviewedNames()
{
  const gateway = vi.fn<IdentityGateway>();
  gateway.mockResolvedValue(verifiedSubject);
  await requestIdentity('x', gateway);
  await requestIdentity('Identity.v1-read', gateway);
  const first = gateway.mock.calls[0]?.[0];
  const next = gateway.mock.calls[1]?.[0];
  assert.equal(first?.name, 'x');
  assert.equal(next?.name, 'Identity.v1-read');
  assert.notEqual(first.arguments, next.arguments);
}
it('retains short and mixed-case tool names across separate attempts', keepsReviewedNames);

/** Reject an invalid account identifier instead of forwarding an unchecked string. */
async function refusesInvalidSubject()
{
  const gateway = vi.fn<IdentityGateway>();
  gateway.mockResolvedValue('unverified\naccount');
  await assert.rejects(requestIdentity(reviewedTool, gateway));
  assert.equal(gateway.mock.calls.length, 1);
}
it('does not repeat a call after a malformed account reply', refusesInvalidSubject);
