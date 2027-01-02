/** @file Check which field values the service logger must keep private. */
import { assert, describe, it } from 'vitest';

import { isSensitiveFieldName } from '../src/names.ts';

/** Capture common field spellings independently of the production match rules. */
const sensitiveExamples = [
  ['authorization', 'Authorization', 'proxy-authorization', 'x-authorization', 'cookie', 'Set-Cookie'],
  ['password', 'PASSWORD', 'dbPassword', 'secret', 'clientSecret', 'client_secret'],
  ['token', 'accessToken', 'refresh_token', 'idtoken', 'apiKey', 'api_key'],
  ['API_KEY', 'APIKey', 'x-api-key', 'masterKey', 'provider_key', 'privateKey'],
  ['DATABASE_URL', 'connectionString'],
];

/** Keep these fields useful to an operator without exposing a credential. */
const publicExamples = [
  'handler', 'event_id', 'stream', 'code', 'state', 'message', 'cookiePolicy', 'authorizationUrl',
  'tokenCount', 'token_count', 'tokenType', 'secretRef', 'secret_ref', 'secret_id',
  'secretName', 'apiKeyId',
];

/** Report the precise private name that failed the check. */
function hideCredentials(...names: string[])
{
  for (const name of names)
    assert.isTrue(isSensitiveFieldName(name), name);
}

/** Distinguish a reference to a credential from its value. */
function keepReferences()
{
  for (const name of publicExamples)
    assert.isFalse(isSensitiveFieldName(name), name);
}

/** A numeric usage count is safe. A credential can also be a number. */
function keepUsageCounts()
{
  assert.isFalse(isSensitiveFieldName('input_tokens', 120));
  assert.isFalse(isSensitiveFieldName('maxOutputTokens', 4096));
  assert.isTrue(isSensitiveFieldName('input_tokens', 'abc123'));
  const tokens = ['abc', 'def'];
  assert.isTrue(isSensitiveFieldName('tokens', tokens));
  assert.isTrue(isSensitiveFieldName('token', 123456));
  assert.isTrue(isSensitiveFieldName('password', 123456));
}

/** Check all field examples against the same public operation. */
function checkFieldNames()
{
  const credentials = it.each(sensitiveExamples);
  credentials('treats %s, %s, ... as sensitive', hideCredentials);
  it('leaves ordinary names alone, and names that only refer to a secret or count one', keepReferences);
  it('keeps a number under a name ending in "tokens" (a usage count), but not a string or a list',
    keepUsageCounts);
}

describe('isSensitiveFieldName', checkFieldNames);
