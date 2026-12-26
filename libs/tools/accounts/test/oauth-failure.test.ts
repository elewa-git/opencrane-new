/** @file Keep a failed personal sign-in useful to the handler without exposing provider details. */
import assert from 'node:assert/strict';

import { test } from 'vitest';
import { z } from 'zod';

import { oauthFailureSchema } from '../src/oauth/oauth-failure.ts';

/** Keep the provider exception available to the server only. */
function keepsException()
{
  const failure = new Error('private provider details');
  const result = oauthFailureSchema.parse(failure);
  assert.equal(result.cause, failure);
  const unconfirmed = 'unknown';
  const publicReply = { status: unconfirmed };
  const copied = { ...result };
  assert.deepEqual(copied, publicReply);
  const visible = z.strictObject({ status: z.string() });
  const body = JSON.stringify(result);
  const reply = visible.parse(JSON.parse(body));
  assert.deepEqual(reply, publicReply);
}

test('consent failure keeps the original error out of JSON and copied replies', keepsException);

/** Keep non-exception rejections under a private error with a fixed message. */
function keepsPrivateRejection()
{
  const rejected = { message: 'private provider details' };
  const result = oauthFailureSchema.parse(rejected);
  const failure = result.cause;
  assert.ok(failure instanceof Error);
  assert.equal(failure.cause, rejected);
  assert.equal(failure.message.includes(rejected.message), false);
  const keys = Object.keys(result);
  assert.deepEqual(keys, ['status']);
}

test('wraps a rejected provider body without exposing it', keepsPrivateRejection);
