import { expect, it } from 'vitest';
import { oauthRedirectUri } from '../src/oauth/oauth-redirect.ts';

it('allows an exact loopback callback for a local browser provider', function localCallback() {
  const redirect = 'http://127.0.0.1:25107/api/my/tools/oauth/callback';
  expect(oauthRedirectUri(redirect)).toBe(redirect);
});
it.each(['http://example.test/callback', 'http://192.168.1.1/callback',
  'http://127.0.0.2:25107/callback', 'http://127.0.0.1:25107/callback?next=elsewhere',
  'http://127.0.0.1:25107/callback#fragment', 'http://user@127.0.0.1:25107/callback'])(
  'refuses an unsafe or ambiguous callback %s', function refused(value) {
    expect(function check() { oauthRedirectUri(value); }).toThrow();
  });
