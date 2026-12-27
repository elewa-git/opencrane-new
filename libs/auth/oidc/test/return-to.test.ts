/** @file Check the destination a browser can follow after sign-in. */
import assert from 'node:assert/strict';

import { describe, it } from 'vitest';

import { sanitizeReturnTo } from '../src/return-to.ts';

const home = '/';
const website = 'https://app.example.test';
const localPath = '/dashboard?tab=2#top';
const external = 'https://evil.example/phish';
const relativeHost = '//evil.example';
const script = 'javascript:alert(1)';

/** A browser treats backslashes as forward slashes when parsing a website address. */
const backslashes = ['/\\evil.example/phish', '/\\/evil.example', '/./\\evil.example'];
/** A browser drops tabs, line breaks and carriage returns before resolving the path. */
const controls = ['/\t/evil.example', '/\n/evil.example', '/\r/evil.example'];
/** Removing dot segments can reveal a second leading slash. */
const dotSegments = ['/.//evil.example', '/..//evil.example', '/a/..//evil.example'];

/** Preserve the member's place within the page. */
function local()
{
  assert.equal(sanitizeReturnTo(localPath), localPath);
}

/** Refuse an address with a different origin. */
function absoluteAddress()
{
  assert.equal(sanitizeReturnTo(external), home);
}

/** Keep a protocol-relative path from navigating to a different website. */
function differentHost()
{
  assert.equal(sanitizeReturnTo(relativeHost), home);
}

/** Use the home page if the member did not start from a link. */
function missingDestination()
{
  assert.equal(sanitizeReturnTo(undefined), home);
  assert.equal(sanitizeReturnTo(''), home);
}

/** Refuse a URL that would run a script. */
function scriptAddress()
{
  assert.equal(sanitizeReturnTo(script), home);
}

/** Require a safe fallback after browser URL parsing. */
function refused(value: string)
{
  assert.equal(sanitizeReturnTo(value), home);
}

/** Resolve the returned path in a browser before checking the origin. */
function sameOrigin()
{
  const attempts = [
    '/\\evil.example', '/\t/evil.example', '/.//evil.example', relativeHost,
    'https://evil.example', '/%2F/evil.example', '/ok',
  ];
  for (const attempt of attempts)
  {
    const result = sanitizeReturnTo(attempt);
    const destination = new URL(result, website);
    assert.equal(destination.origin, website);
  }
}

/** Keep browser parsing cases separate from the provider exchange. */
function returnPaths()
{
  it('keeps a local path with its query and fragment', local);
  it('replaces an absolute URL with /', absoluteAddress);
  it('replaces a protocol-relative URL with /', differentHost);
  it('replaces a missing or empty value with /', missingDestination);
  it('replaces a script URL with /', scriptAddress);
  const checkBackslashes = it.each(backslashes);
  checkBackslashes('replaces the backslash trick %j with /', refused);
  const checkControls = it.each(controls);
  checkControls('replaces the control-character trick %j with /', refused);
  const checkSegments = it.each(dotSegments);
  checkSegments('replaces the dot-segment trick %j with /', refused);
  it('never returns something a browser would resolve to another origin', sameOrigin);
}
describe('sanitizeReturnTo', returnPaths);
