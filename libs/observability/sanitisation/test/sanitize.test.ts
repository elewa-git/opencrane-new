/** @file Verify redaction, truncation and the fallback for malformed log lines. */
import { assert, describe, it } from 'vitest';

import { parseLogLine } from '@opencrane/logging-fixture/record';
import type { LogFields } from '@opencrane/observability-redaction/types';

import { sanitizeLogFields, sanitizeLogLine } from '../src/sanitize.ts';

/** Keep the expected text independent of the values in the implementation. */
const hidden = '[Redacted]';
const shortened = '[Truncated]';
const databaseError = 'DatabaseError';

/** Keep the harmless request header while hiding credentials in either direction. */
function filterHeaders()
{
  const request = {
    authorization: 'Bearer secret-value',
    cookie: 'session=abc',
    accept: 'json',
    'x-api-key': 'c',
  };
  const response = { 'set-cookie': 'session=abc; HttpOnly', 'proxy-authorization': 'Basic abc' };
  const fields = {
    req: { headers: request },
    res: { headers: response },
    api_key: 'a',
    apiKey: 'b',
  };
  const cleaned = sanitizeLogFields(fields);
  const expected = {
    req: { headers: { authorization: hidden, cookie: hidden, accept: 'json', 'x-api-key': hidden } },
    res: { headers: { 'set-cookie': hidden, 'proxy-authorization': hidden } },
    api_key: hidden,
    apiKey: hidden,
  };
  assert.deepEqual(cleaned, expected);
}

/** Apply field name checks at each depth without hiding harmless siblings. */
function filterPrivateNames()
{
  const deeper = {
    refreshToken: 'rt_abc',
    PASSWORD: 'HUNTER3',
    masterKey: 'mk',
    DATABASE_URL: 'postgres://u:p@h/db',
  };
  const input = {
    password: 'hunter2',
    clientSecret: 'cs_abc',
    nested: { deeper },
    harmless: 'left alone',
  };
  const expected = {
    password: hidden,
    clientSecret: hidden,
    nested: {
      deeper: { refreshToken: hidden, PASSWORD: hidden, masterKey: hidden, DATABASE_URL: hidden },
    },
    harmless: 'left alone',
  };
  assert.deepEqual(sanitizeLogFields(input), expected);
}

/** Distinguish token counts and references from the actual contents of a token. */
function keepCounts()
{
  const kept = {
    input_tokens: 120,
    output_tokens: 45,
    maxOutputTokens: 4096,
    tokenCount: 3,
    secretRef: 'secrets/acme-odoo',
    secret_id: 's_1',
  };
  assert.deepEqual(sanitizeLogFields(kept), kept);
  const sensitive = { input_tokens: 'abc123', tokens: ['abc'], token: { value: 'abc' } };
  const expected = { input_tokens: hidden, tokens: hidden, token: hidden };
  assert.deepEqual(sanitizeLogFields(sensitive), expected);
}

/** Check the full query is gone even for addresses embedded inside a message. */
function dropQueries()
{
  const input = {
    msg: 'Route GET:/nope?token=SECRET_A&code=SECRET_B not found',
    nested: { list: ['/cb?access_token=SECRET_C&keep=1', { token: 'b' }, { safe: 'c' }] },
  };
  const expected = {
    msg: 'Route GET:/nope not found',
    nested: { list: ['/cb', { token: hidden }, { safe: 'c' }] },
  };
  assert.deepEqual(sanitizeLogFields(input), expected);
}

/** Treat a special property as data while leaving the object prototype alone. */
function keepOwnProperty()
{
  const input = { ['__proto__']: { token: 'SECRET_PROTO', ok: 1 } };
  const out = sanitizeLogFields(input);
  assert.strictEqual(Object.getPrototypeOf(out), Object.prototype);
  const expected = { ['__proto__']: { token: hidden, ok: 1 } };
  assert.deepEqual(out, expected);
  const keys = Object.keys(out);
  assert.deepEqual(keys, ['__proto__']);
}

/** Supply more levels than the logger is allowed to inspect. */
function truncateNestedValue()
{
  let deep: LogFields = { leaf: 'bottom' };
  for (let index = 0; index < 20; index++)
    deep = { child: deep };

  const input = { deep };
  const out = JSON.stringify(sanitizeLogFields(input));
  assert.ok(out.includes(shortened));
  assert.ok(!out.includes('bottom'));
}

/** Require a safe result even when reading a field throws. */
function rejectUnreadableFields()
{
  const hostile = {
    /** Simulate an application property that cannot be read. */
    get poison(): string
    {
      throw new Error('boom');
    },
  };
  const expected = { logFields: hidden };
  assert.deepEqual(sanitizeLogFields(hostile), expected);
}

/** Exercise the in-memory field checks separately from serialisation. */
function fieldCases()
{
  it(
    'redacts the Authorization, Cookie, Set-Cookie and Proxy-Authorization headers ' +
    'and the api_key / x-api-key spellings, wherever they are nested',
    filterHeaders,
  );
  it(
    'redacts fields named like secret/password/token at any depth, ' +
    'case-insensitively, and keeps their harmless siblings',
    filterPrivateNames,
  );
  it(
    'keeps usage counts and secret references, but still redacts a string, list or ' +
    'object under a sensitive name',
    keepCounts,
  );
  it(
    'drops entire queries in any string, and walks every element of an array, at any depth',
    dropQueries,
  );
  it(
    'keeps a field literally named __proto__ as a field, and still redacts inside it',
    keepOwnProperty,
  );
  it('truncates rather than recursing past a bounded depth', truncateNestedValue);
  it('fails closed to a single redacted marker if walking the value throws', rejectUnreadableFields);
}

describe('sanitizeLogFields', fieldCases);

/** Preserve the record terminator so the next log line stays separate. */
function cleanCompleteLine()
{
  const fields = {
    level: 30,
    msg: 'hi',
    headers: { authorization: 'Bearer SECRET_L' },
    url: '/x?token=SECRET_U&ok=1',
  };
  const line = JSON.stringify(fields);
  const out = sanitizeLogLine(`${line}\n`);
  const expected = { level: 30, msg: 'hi', headers: { authorization: hidden }, url: '/x' };
  assert.ok(out.endsWith('\n'));
  assert.deepEqual(parseLogLine(out), expected);
}

/** Reject a malformed line without including its contents in the fallback. */
function dropInvalidLine()
{
  const out = sanitizeLogLine('not json, token=SECRET_RAW password=SECRET_PW');
  assert.ok(!out.includes('SECRET_'));
  const failure = parseLogLine(out);
  assert.strictEqual(failure['level'], 50);
  assert.strictEqual(failure['msg'], 'log line dropped: it could not be sanitised');
  assert.strictEqual(typeof failure['time'], 'number');
}

/** Check complete JSON records at the point they leave the logger. */
function lineCases()
{
  it(
    'sanitises a finished JSON line, keeps every other field, and still ends with a newline',
    cleanCompleteLine,
  );
  it('drops a line that is not valid JSON and never writes its text', dropInvalidLine);
}

describe('sanitizeLogLine', lineCases);

/** Keep the SQLSTATE both before and after serialisation without private database details. */
function redactDatabaseFailure()
{
  const fields = {
    code: '23505',
    severity: 'ERROR',
    detail: 'sensitive',
    stack: 'private',
    message: 'private',
  };
  const safe = { type: databaseError, code: '23505', message: 'Database operation failed' };
  const nested = { errors: [fields], attempts: 4, detail: undefined };
  const cleaned = sanitizeLogFields(nested);
  const beforeWriting = { errors: [safe], attempts: 4, detail: undefined };
  assert.deepEqual(cleaned, beforeWriting);
  assert.ok(Object.hasOwn(cleaned, 'detail'));
  const line = JSON.stringify(nested);
  const output = sanitizeLogLine(line);
  const written = { errors: [safe], attempts: 4 };
  assert.ok(output.endsWith('\n'));
  assert.deepEqual(parseLogLine(output), written);
  const expected = '{"errors":[{"type":"DatabaseError","code":"23505",' +
    '"message":"Database operation failed"}],"attempts":4}\n';
  assert.strictEqual(output, expected);
}

/** Make sure every visited copy of the same object is checked. */
function truncateLoop()
{
  const fields = { token: 'private' };
  const cycle = { self: fields };
  Object.assign(fields, cycle);
  const cleaned = JSON.stringify(sanitizeLogFields(fields));
  assert.ok(cleaned.includes(shortened));
  assert.ok(!cleaned.includes('private'));
}

it('replaces a nested database failure in fields and on the wire', redactDatabaseFailure);
it('stops walking cyclic fields and keeps every copy redacted', truncateLoop);

/** Keep unusual property names and the standard JSON representation of infinity. */
function preserveSpecialNames()
{
  const line = '{"__proto__":{"password":"private","ok":1},"constructor":false,"number":1e999}';
  const safe = '{"__proto__":{"password":"[Redacted]","ok":1},"constructor":false,"number":null}';
  assert.strictEqual(sanitizeLogLine(line), safe + '\n');
}

/** Exercise the depth limit with more nesting than a recursive walk can handle. */
function truncateDeepLine()
{
  const line = '['.repeat(20000) + '"private"' + ']'.repeat(20000);
  const result = '['.repeat(12) + '"[Truncated]"' + ']'.repeat(12);
  assert.strictEqual(sanitizeLogLine(line), result + '\n');
}

it('keeps special JSON keys and the normal JSON number representation', preserveSpecialNames);
it('stops a deep log line at the normal redaction limit', truncateDeepLine);

/** Keep an unsupported nested symbol out of the complete record. */
function rejectUnsupportedEntry()
{
  const fields = { message: 'private' };
  const property = { value: [Symbol('unsupported')], enumerable: true };
  Object.defineProperty(fields, 'nested', property);
  const expected = { logFields: hidden };
  assert.deepEqual(sanitizeLogFields(fields), expected);
}

it('redacts the whole record if a direct field contains non-JSON data', rejectUnsupportedEntry);

/** Verify that an accessor cannot grow the part of an array being checked. */
function boundGrowingArray()
{
  const values = new Array<string>(2);

  /** Extend the input on its first read and leave the second position empty. */
  function extend()
  {
    values.push('later');
    return 'first';
  }

  const first = { get: extend, enumerable: true };
  Object.defineProperty(values, 0, first);
  const input = { values };
  const clean = sanitizeLogFields(input);
  const sparse = new Array<string>(2);
  sparse[0] = 'first';
  const expected = { values: sparse };
  assert.deepEqual(clean, expected);
  const received = clean['values'];
  assert(Array.isArray(received));
  assert.ok(!Object.hasOwn(received, '1'));
}

it('keeps sparse arrays and stops at the original length during a read', boundGrowingArray);
