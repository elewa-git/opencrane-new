/** @file Check that the live probe can establish the same computer identity as a worker. */
import { expect, test, vi } from 'vitest';

import { tokenVerifier } from '@opencrane/auth/tokens';

import { jsonObject } from '../../src/json/message.ts';
import { credentialIdentity } from '../../src/supervisor/credential-identity.ts';
import { probeCredential } from './credential.ts';

async function acceptsInstalledIdentity()
{
  const credential = await probeCredential();
  const keys = { keys: [credential.verifier] };
  const issuer = tokenVerifier(keys, 'fixture');
  const claims = await issuer.verify(credential.value, 'agentgateway', credential.id);
  vi.stubEnv('POD_UID', 'fixture-pod');
  try
  {
    const verifiedClaims = jsonObject(claims);
    const identity = credentialIdentity(credential.value, credential.verifier, verifiedClaims);
    const expected = {
      generation: 1, computer: 'probe-computer', assistant: 'probe', podUid: 'fixture-pod',
    };
    const installed = expect(identity);
    installed.toMatchObject(expected);
    const publicKey = expect(credential.verifier);
    publicKey.not.toHaveProperty('d');
  }
  finally
  {
    vi.unstubAllEnvs();
  }
}

test('the image probe gives the installer a signed generation and a public key', acceptsInstalledIdentity);
