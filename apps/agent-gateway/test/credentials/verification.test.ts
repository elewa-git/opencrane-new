/** @file Exercise the actual Server and Gateway certificates without using a real MCP. */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, onTestFinished } from 'vitest';

import { gatewayKeyCheck } from '@opencrane/tools-credentials-verification/client';
import type {
  CheckPersonalKey,
  KeyCheck,
} from '@opencrane/tools-credentials-verification/check.types';
import { keyCheckTls } from '@opencrane/tools-credentials-verification/tls';

import {
  ensureKeyCheckCredentials,
  keyCheckFiles,
} from '../../../../infra/dev-stack/key-check-certificates.ts';
import { startKeyChecks } from '../../src/credentials/listener.ts';

const check: KeyCheck = {
  memberId: 'alice',
  silo: 'installation',
  serverId: 'personal',
  connectionId: 'reviewed',
  sequence: 19,
  material: 'candidate-key-fixture',
};
const subject = 'account-a';

/** Keep private files in a fresh installation for each pair of test peers. */
async function identities()
{
  const prefix = join(tmpdir(), 'personal-key-');
  const directory = await mkdtemp(prefix);

  /** Remove this test's role material when the connection has drained. */
  async function clean()
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
  onTestFinished(clean);
  await ensureKeyCheckCredentials(directory);
  const roles = keyCheckFiles(directory);
  const client = await keyCheckTls(roles.server);
  const gateway = await keyCheckTls(roles.gateway);
  return { client, gateway };
}

/** Bind an ephemeral port and stop the listener before removing the role files. */
async function handoff(verify: CheckPersonalKey)
{
  const roles = await identities();
  const service = await startKeyChecks(0, roles.gateway, verify);
  onTestFinished(service.close);
  const send = gatewayKeyCheck(service.url, roles.client);
  return { send, service, roles };
}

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

  const { send } = await handoff(fail);
  await assert.rejects(send(check), /^Error: Identity not verified$/u);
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
