/** @file Pin the private verification request and keep tool selection out of Server. */

import assert from 'node:assert/strict';
import { it } from 'vitest';

import { checkRequest, checkReply } from '../src/check.ts';
import { installedKeyCheck, keyCheckEndpoint } from '../src/client.ts';

const submission = {
  silo: 'example',
  memberId: 'alice',
  serverId: 'reviews',
  connectionId: 'personal',
  sequence: 12,
  material: 'synthetic-test-only',
};
const result = { subject: 'account-124' };

/** Verify the shape independently from the API used to submit keys in the browser. */
function personalCheck()
{
  assert.deepEqual(checkRequest.parse(submission), submission);
  assert.deepEqual(checkReply.parse(result), result);
}
it('accepts a single candidate and replies with only the checked account subject', personalCheck);

const ForgedCommand = { Pay: 'pay' } as const;
const additional = [
  { locator: 'https://unreviewed.example' },
  { toolName: 'change_data' },
  { arguments: { action: ForgedCommand.Pay } },
  { headers: { Authorization: 'example' } },
  { network: {} },
  { sequence: 0 },
  { material: '' },
  { material: 'test\r\nexample' },
];

/** Reject every attempt to replace the checked destination or reuse a malformed credential. */
function refuseOverride(field: typeof additional[number])
{
  const attempted = { ...submission, ...field };
  const checked = checkRequest.safeParse(attempted);
  assert.equal(checked.success, false);
}
it.each(additional)('refuses an unsafe identity handoff %o', refuseOverride);

/** Keep secrets and private diagnostic data out of the Server reply. */
function privateReply()
{
  const echoed = { ...result, material: submission.material };
  const checked = checkReply.safeParse(echoed);
  assert.equal(checked.success, false);
}
it('rejects extra reply fields', privateReply);

const unsafeDestinations = [
  'https://127.0.0.1:0',
  'http://127.0.0.1:43009', 'https://elsewhere.example:43009',
  'https://user@127.0.0.1:43009', 'https://127.0.0.1:43009/other',
  'https://127.0.0.1:43009/?extra=true', 'https://127.0.0.1:43009#token',
];

/** Never use a plaintext, redirected or operator-selected upstream to check an unsaved key. */
function refuseDestination(destination: string)
{
  assert.throws(keyCheckEndpoint.bind(undefined, destination));
}
it.each(unsafeDestinations)('refuses an unsafe Gateway address %s', refuseDestination);

/** Keep the installed port and use only the dedicated verification operation. */
function fixedEndpoint()
{
  const url = keyCheckEndpoint('https://127.0.0.1:43122');
  assert.equal(url.href, 'https://127.0.0.1:43122/personal-keys/verify');
}
it('uses the installation’s private HTTPS port', fixedEndpoint);

/** Keep recovery and unconfigured installations from acquiring a key-check capability. */
async function disabledChecks()
{
  const recovery = {
    GATEWAY_KEY_CHECK_URL: 'https://127.0.0.1:43122',
    PILOT_RESTORE_READ_ONLY: 'true',
  };
  const missing = await installedKeyCheck({});
  const restored = await installedKeyCheck(recovery);
  assert.equal(missing, undefined);
  assert.equal(restored, undefined);
}
it('does not load private key files for read-only recovery or absent configuration', disabledChecks);

/** A configured endpoint must never fall back to an unauthenticated request. */
async function missingIdentity()
{
  const environment = { GATEWAY_KEY_CHECK_URL: 'https://127.0.0.1:43122' };
  const client = installedKeyCheck(environment);
  await assert.rejects(client, /Incomplete personal key check identity/);
}
it('requires private credentials when verification is enabled', missingIdentity);
