/** @file Exercise the actual Server and Gateway certificates without using a real MCP. */

import assert from 'node:assert/strict';
import { it } from 'vitest';

import { gatewayKeyCheck } from '@opencrane/tools-credentials-verification/client';
import type { KeyCheck } from '@opencrane/tools-credentials-verification/check.types';

import { handoff, identities } from '../../../../infra/dev-stack/test/key-check.ts';

const check: KeyCheck = {
  memberId: 'alice',
  silo: 'installation',
  serverId: 'personal',
  connectionId: 'reviewed',
  sequence: 19,
  material: 'candidate-key-fixture',
};
const subject = 'account-a';

/** Check that the verifier receives exactly the candidate that belongs to this connection. */
async function acceptsServer()
{
  let attempts = 0;

  /** Respond with the account identifier only. */
  function verify(input: KeyCheck)
  {
    attempts += 1;
    assert.deepEqual(input, check);
    return Promise.resolve(subject);
  }

  const { send } = await handoff(verify);
  const account = await send(check);
  assert.equal(account, subject);
  assert.equal(attempts, 1);
}
it('authenticates both services before checking the account once', acceptsServer);

/** A failed request must never reach a different tool or be attempted again. */
async function refusesSecondAttempt()
{
  let attempts = 0;

  /** Simulate an upstream failure with sensitive diagnostic text. */
  function fail()
  {
    attempts += 1;
    const error = new Error(check.material);
    return Promise.reject<string>(error);
  }

  const { send, gatewayLogs } = await handoff(fail);
  await assert.rejects(send(check), /^Error: Identity not verified$/u);
  assert.equal(gatewayLogs.length, 1);
  const output = gatewayLogs.join('\n');
  assert.match(output, /unclassified/);
  assert.ok(!output.includes(check.material));
  assert.equal(attempts, 1);
}
it('returns a safe refusal without forwarding private diagnostics or retrying', refusesSecondAttempt);

/** Prove that only the matching Server leaf can reach the private verifier. */
async function rejectsOtherRoles()
{
  let attempts = 0;

  /** Record any request that unexpectedly reaches the cleartext operation. */
  function probe()
  {
    attempts += 1;
    return Promise.resolve(subject);
  }

  const { service, roles } = await handoff(probe);
  const second = await identities();
  const stranger = { ...second.client, ca: roles.client.ca };
  const foreign = gatewayKeyCheck(service.url, stranger);
  await assert.rejects(foreign(check));
  const swapped = gatewayKeyCheck(service.url, roles.gateway);
  await assert.rejects(swapped(check));
  const untrusted = gatewayKeyCheck(service.url, second.client);
  await assert.rejects(untrusted(check));
  assert.equal(attempts, 0);
}
it('refuses another installation, an untrusted listener and a swapped role', rejectsOtherRoles);

/** A successful status still cannot send the key back as an account name. */
async function rejectsEcho()
{
  /** Return a credential-bearing subject in a well-formed reply. */
  function echo(input: KeyCheck)
  {
    return Promise.resolve(input.material);
  }

  const { send } = await handoff(echo);
  await assert.rejects(send(check), /^Error: Identity not verified$/u);
}
it('refuses a credential echo on the private channel', rejectsEcho);
