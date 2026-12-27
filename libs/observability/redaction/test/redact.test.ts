/** @file Pin the public text left after removing private request details. */
import { assert, describe, it } from 'vitest';

import { redactUrl } from '../src/redact.ts';

/** Keep the expected output independent from the path patterns used by Server. */
const privateText: [string, string][] = [
  ['/callback?token=SECRET123', '/callback'],
  ['/conversations/123?page=2&sort=asc#top', '/conversations/123'],
  [
    'https://api.opencrane.test/a/../cb?token=one&x=1&token=two#frag',
    'https://api.opencrane.test/a/../cb',
  ],
  ['//[x?token=SECRET_BRACKET', '//[x'],
  ['http://[bad?token=SECRET_HOST&keep=1', 'http://[bad'],
  ['https://app.test/cb#access_token=SECRET_FRAG&state=abc', 'https://app.test/cb'],
  ['/cb?%74oken=SECRET_ENC', '/cb'],
  ['/cb?next=/x?token=SECRET_Q2', '/cb'],
  ['Route GET:/nope?token=SECRET_B404&code=SECRET_CODE not found', 'Route GET:/nope not found'],
  ['callback /cb?requestId=prefix\'private-canary trailing text', 'callback /cb'],
  [
    '/api/conversations/private-canary/history//?unknown=private-canary',
    '/api/conversations/:conversationId/history//',
  ],
  ['/api/org/history/private-canary?unknown=private-canary', '/api/org/history/:auditId'],
];

/** Plain text without private paths, queries or fragments should pass through unchanged. */
const plainText = [
  'https:// bad host/path', '', 'token refreshed for password reset', '/healthz',
];

/** Compare exact text so a leaked query or missing suffix fails the example. */
function checkRedacted(text: string, expected: string)
{
  assert.strictEqual(redactUrl(text), expected);
}

/** Verify that logging a normal message keeps the original text. */
function checkUnchanged(text: string)
{
  assert.strictEqual(redactUrl(text), text);
}

/** Distinguish a missing route from unrelated messages that end with the same words. */
function checkMissingRoute()
{
  const route = 'Route POST:/submit?name=private not found';
  const message = 'Unable to read /submit?name=private not found';
  assert.strictEqual(redactUrl(route), 'Route POST:/submit not found');
  assert.strictEqual(redactUrl(message), 'Unable to read /submit');
}

/** Remove both identifiers even when a member change address has no query. */
function checkMemberChange()
{
  const path = '/api/members/private-member/changes/private-command/';
  assert.strictEqual(redactUrl(path), '/api/members/:memberId/changes/:commandId/');
}

/** Register examples for the URL filter shared by Server and the service logger. */
function checkAddresses()
{
  const hidden = it.each(privateText);
  hidden('drops the entire query or fragment in %s', checkRedacted);
  const plain = it.each(plainText);
  plain('keeps text without queries or fragments: %s', checkUnchanged);
  it('keeps the missing route suffix only for the Fastify fallback', checkMissingRoute);
  it('hides member and change identifiers without needing a query', checkMemberChange);
}

describe('redactUrl', checkAddresses);
