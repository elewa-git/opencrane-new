import { assert, it } from 'vitest';
import { sessionIdentitySchema } from '@opencrane/protocol-identity-sessions';

function distinguishMissingIdentity()
{
  const signedOut = { authenticated: false, user: null };
  const withoutName = { authenticated: true, user: {} };
  assert.deepEqual(sessionIdentitySchema.parse(signedOut), signedOut);
  assert.deepEqual(sessionIdentitySchema.parse(withoutName), withoutName);
  assert.isFalse(sessionIdentitySchema.safeParse({ authenticated: true }).success);
}

it('distinguishes signing out from a missing name suggestion', distinguishMissingIdentity);
