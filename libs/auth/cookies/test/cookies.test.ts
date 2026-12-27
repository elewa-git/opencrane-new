/** @file Check the cookie headers a browser sends and receives during sign-in. */
import { assert, describe, it } from 'vitest';

import { clearCookie, cookieValues, serializeCookie } from '../src/cookies.ts';

const sessionName = 'oc_session';
const sessionValue = 'abc';

/** Keep the default protections on a cookie for the whole site. */
function protectedSession()
{
  const header = serializeCookie(sessionName, sessionValue);
  assert.strictEqual(header, 'oc_session=abc; Path=/; HttpOnly; Secure; SameSite=Lax');
}

/** Keep the other protections when opting into local HTTP. */
function localSession()
{
  const options = { secure: false, maxAgeSeconds: 60 };
  const header = serializeCookie(sessionName, sessionValue, options);
  assert.strictEqual(header, 'oc_session=abc; Path=/; Max-Age=60; HttpOnly; SameSite=Lax');
}

/** Check the response text independently of the header builder. */
function sessionHeaders()
{
  it('defaults to HttpOnly, Secure, SameSite=Lax, Path=/', protectedSession);
  it('can drop Secure for local http development', localSession);
}

/** Ask the browser to forget the session as soon as it reads the response. */
function expireSession()
{
  const header = clearCookie(sessionName);
  assert.strictEqual(header, 'oc_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax');
}

/** Remove the cookie under the same path even when the caller changes the defaults. */
function expireLocalCookie()
{
  const options = { secure: false, httpOnly: false, path: '/account' };
  const header = clearCookie('attempt', options);
  assert.strictEqual(header, 'attempt=; Path=/account; Max-Age=0; SameSite=Lax');
}

/** Check removal for a whole website and a single path. */
function removalHeaders()
{
  it('sets Max-Age=0', expireSession);
  it('preserves the caller’s path and browser options when clearing', expireLocalCookie);
}

/** Keep matching values in the order sent by the browser. */
function duplicateValues()
{
  const values = cookieValues('a=1; b=2; a=three%20four', 'a');
  assert.deepEqual(values, ['1', 'three four']);
}

/** Treat the missing header as a request without a cookie. */
function missingHeader()
{
  const values = cookieValues(undefined, sessionName);
  assert.deepEqual(values, []);
}

/** Let the session reader decide whether it can use a malformed value. */
function malformed()
{
  const values = cookieValues('oc_session=abc%zz', sessionName);
  assert.deepEqual(values, ['abc%zz']);
}

/** Check that malformed neighbours leave the matching values intact. */
function requestSegments()
{
  const header = 'broken; OC_SESSION=a; oc_session = b=c ; oc_session=';
  const values = cookieValues(header, sessionName);
  assert.deepEqual(values, ['b=c', '']);
}

/** Check which values arrive at the session reader. */
function requestHeaders()
{
  it('keeps each value of the named cookie in order', duplicateValues);
  it('returns an empty list for a missing header', missingHeader);
  it('leaves a malformed percent escape in the value for the session check', malformed);
  it('ignores malformed segments and keeps empty values and embedded equals signs', requestSegments);
}

describe('serializeCookie', sessionHeaders);
describe('clearCookie', removalHeaders);
describe('cookieValues', requestHeaders);
