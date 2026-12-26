/** @file Keep operator scope settings compatible without authorising an agent call. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import { toolNameSchema } from '@opencrane/protocol-tools-requests/name';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';

const digest = 'a'.repeat(64);
const settings = {
  serverId: 'calendar',
  connectionId: 'reviewed',
  endpointDigest: digest,
  policyRevision: 1,
  issuer: 'https://accounts.example.test',
  consentEndpoint: 'https://accounts.example.test/consent',
  redirectUri: 'https://silo.example.test/complete',
  clientId: 'calendar-client',
  protocolScopes: ['openid'],
  toolScopes: { 'calendar.read': ['events:read'] },
};

/** Keep the allowed length, count and characters of a saved OAuth scope. */
function checkScopeBounds()
{
  const longest = 's'.repeat(200);
  const scopes = Array<string>(64);
  scopes.fill(longest);
  const maximum = { ...settings, protocolScopes: scopes };
  const accepted = oauthConfigurationSchema.parse(maximum);
  assert.deepEqual(accepted, maximum);

  const invalidLists = [
    [...scopes, 'extra'],
    [longest + 's'],
    [''],
    ['contains space'],
    ['double"quote'],
    ['back\\slash'],
  ];
  for (const list of invalidLists) {
    const protocol = { ...settings, protocolScopes: list };
    const tool = { ...settings, toolScopes: { read: list } };
    const protocolResult = oauthConfigurationSchema.safeParse(protocol);
    const toolResult = oauthConfigurationSchema.safeParse(tool);
    assert.equal(protocolResult.success, false);
    assert.equal(toolResult.success, false);
  }
}

/** Check the saved digest before an account can be compared with the registered endpoint. */
function checkEndpointDigest()
{
  const invalidDigests = ['A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), 'x'.repeat(64)];
  for (const endpointDigest of invalidDigests) {
    const candidate = { ...settings, endpointDigest };
    const result = oauthConfigurationSchema.safeParse(candidate);
    assert.equal(result.success, false);
  }
}

/** A correctly spelled settings entry cannot give an agent a reserved operation name. */
function checkReservedNames()
{
  const reserved = ['constructor', '__proto__'];
  for (const name of reserved) {
    const candidate = { ...settings, toolScopes: { [name]: ['read'] } };
    const operator = oauthConfigurationSchema.safeParse(candidate);
    const request = toolNameSchema.safeParse(name);
    assert.equal(operator.success, true);
    assert.equal(request.success, false);
  }
}

it('checks the same scope boundaries for sign-in and for individual tools', checkScopeBounds);
it('requires the original lower-case endpoint digest format', checkEndpointDigest);
it('keeps the stricter rule for calls even when settings contain a reserved name', checkReservedNames);
