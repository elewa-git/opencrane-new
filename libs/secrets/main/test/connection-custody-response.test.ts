/** @file Confirm the private reply reader applies the caller's check within its byte limit. */

import assert from 'node:assert/strict';

import { it } from 'vitest';
import { z } from 'zod';

import { readResponse } from '../src/custody/connection-custody-response.ts';

const account = z.object({ subject: z.string() });
const checkAccount = account.parse.bind(account);

/** The caller receives only the fields its schema accepted. */
async function checkedReply()
{
  const response = new Response('{"subject":"member","irrelevant":"private"}');
  const result = await readResponse(response, checkAccount);
  const expected = { subject: 'member' };
  assert.deepEqual(result, expected);
}
it('returns only validated account fields', checkedReply);

/** A caller handling refusals can distinguish an invalid shape from invalid JSON. */
async function invalidShape()
{
  const response = new Response('{"subject":42}');
  const tryAccount = account.safeParse.bind(account);
  const result = await readResponse(response, tryAccount);
  assert.equal(result.success, false);
  const required = new Response('{"subject":42}');
  await assert.rejects(readResponse(required, checkAccount), z.ZodError);
}
it('keeps required and optional validation distinct', invalidShape);

/** Apply the byte limit before calling the validator, including multibyte characters. */
async function boundedReply()
{
  const data = '{"subject":"é"}';
  const size = Buffer.byteLength(data);
  let count = 0;

  /** Count only documents that have reached the account check. */
  function validate(document: z.core.util.JSONType)
  {
    count++;
    return account.parse(document);
  }

  const valid = new Response(data);
  const result = await readResponse(valid, validate, size);
  assert.equal(result.subject, 'é');
  const oversized = new Response(data);
  const tooLarge = { message: 'Connection custody response too large' };
  await assert.rejects(readResponse(oversized, validate, size - 1), tooLarge);
  const malformed = new Response('{');
  await assert.rejects(readResponse(malformed, validate), SyntaxError);
  const empty = new Response(null);
  const invalid = { message: 'Connection custody response invalid' };
  await assert.rejects(readResponse(empty, validate), invalid);
  assert.equal(count, 1);
}
it('checks the exact byte limit before decoding or validating the reply', boundedReply);
