import { dirname } from 'node:path';
import { expect, it } from 'vitest';
import { sendProviderTest } from '@opencrane/agents-verification/agent';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { providerSecrets } from '@opencrane/secrets-files/provider-secrets';
import { startTestDecision } from '@opencrane/models-requests-fixture/decision';
import { fixture } from '@opencrane/models-runtime-fixture';

const command = {
  providerId: 'primary', commandId: 'check', expectedRevision: 1, action: 'skip',
};

/** Every refusal must withhold the provider key, even for an authenticated request. */
async function refused(response: Response, status: number)
{
  expect(response.status).toBe(status);
  expect(response.headers.has('x-provider-key')).toBe(false);
  expect(await response.json()).toStrictEqual({ status: 'refused' });
}

/** Check the exact signed command before considering its action or a reservation. */
async function checksSignedCommand()
{
  const setup = await fixture();
  const secrets = providerSecrets(dirname(setup.options.keyFile) + '/custody');
  const options = { secrets, sendProviderTest, gatewayUrl: 'http://127.0.0.1:0' };
  const listener = await startTestDecision(setup.actor, setup.identity, setup.binding,
    { providers: options });
  const verify = listener.commandUrl + '/providers/verify';
  const gateway = listener.url + '/authorize/providers/primary';
  const member = { silo: 'test', memberId: 'alice' };
  const method = 'POST';
  try
  {
    const extra = { extra: 'unexpected', ...command };
    const signed = { ...member, commandDigest: sha256HexOfJson(extra) };
    const token = await setup.tokens.providerVerification(signed);
    const headers = { authorization: 'Bearer ' + token.value };
    const body = JSON.stringify(extra);
    await refused(await fetch(verify), 403);
    await refused(await fetch(verify, { method, body: '{' }), 503);
    await refused(await fetch(verify, { method, body }), 403);
    await refused(await fetch(verify, { method, body, headers }), 400);
    const reordered = JSON.stringify({ ...command, extra: extra.extra });
    await refused(await fetch(verify, { method, body: reordered, headers }), 403);

    const grant = { ...member, commandDigest: sha256HexOfJson(command) };
    const permission = await setup.tokens.providerVerification(grant);
    const permit = { 'x-provider-token': permission.value };
    const changed = JSON.stringify({ ...command, ['__proto__']: 'changed' });
    await refused(await fetch(verify, { method, headers: permit, body: changed }), 503);
    const commandHeader = Buffer.from(JSON.stringify(command)).toString('base64url');
    const request = { ...permit, 'x-provider-command': commandHeader };
    const broken = { 'x-provider-command': commandHeader, 'x-provider-reservation': 'bad' };
    const authorised = { ...broken, ...permit };
    const changedHeader = Buffer.from(changed).toString('base64url');
    const withExtra = { ...authorised, 'x-provider-command': changedHeader };
    const oversized = { 'x-provider-command': 'a'.repeat(8193) };
    await refused(await fetch(gateway, { headers: oversized }), 400);
    await refused(await fetch(gateway, { headers: broken }), 403);
    await refused(await fetch(gateway, { headers: authorised }), 400);
    await refused(await fetch(gateway, { headers: withExtra }), 403);
    await refused(await fetch(gateway, { headers: request }), 403);
    // A valid JSON number may overflow in JavaScript. The signature check still comes first.
    await refused(await fetch(verify, { method, body: '1e400' }), 403);
    await refused(await fetch(verify, { method, body: '[]' }), 403);
    await refused(await fetch(verify, { method, body: 'null' }), 403);
    expect(setup.providerRequests()).toHaveLength(0);
    expect(setup.actor.state.reservations).toHaveLength(0);
  }
  finally
  {
    await listener.close();
    await setup.close();
  }
}

it('checks the exact provider command before its shape or reservation', checksSignedCommand);
