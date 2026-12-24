/** @file Check the diagnostics that survive redaction of a rejected value. */
import { expect, it } from 'vitest';
import { logCauseSchema } from '../src/sanitize.ts';
import { REDACTED_VALUE } from '../src/redact.ts';
import { recordingLogger } from './recording-logger.ts';

/** Keep error details available to the serialiser and hide private fields attached to the error. */
function preservesErrorDetails()
{
  const { logger, lines, text } = recordingLogger();
  const details = { statusCode: 502, headers: { authorization: 'PRIVATE_HEADER' } };
  const failure = Object.assign(new TypeError('Unable to save request'), details);
  const cause = logCauseSchema.parse(failure);
  expect(cause).toBe(failure);
  const fields = { err: cause };
  logger.error(fields, 'Save failed');

  const headers = { authorization: REDACTED_VALUE };
  const err = {
    type: 'TypeError',
    message: failure.message,
    stack: failure.stack,
    statusCode: 502,
    headers,
  };
  expect(lines()[0]).toMatchObject({ err });
  expect(text()).not.toContain('PRIVATE_');
}

it('preserves the original error and removes credentials from its properties', preservesErrorDetails);

/** A plain rejected value must go through the same final redaction as an Error. */
function redactsNestedDetails()
{
  const { logger, lines, text } = recordingLogger();
  const details = { url: '/operation?token=PRIVATE_QUERY', headers: { cookie: 'PRIVATE_COOKIE' } };
  const failure = { operation: 'save', attempts: [details], config: { apiKey: 'PRIVATE_KEY' } };
  const cause = logCauseSchema.parse(failure);
  expect(cause).toBe(failure);
  const fields = { err: cause };
  logger.error(fields, 'Save failed');

  const attempt = { url: '/operation', headers: { cookie: REDACTED_VALUE } };
  const err = { operation: 'save', attempts: [attempt], config: { apiKey: REDACTED_VALUE } };
  expect(lines()[0]).toMatchObject({ err });
  expect(text()).not.toContain('PRIVATE_');
}

it('redacts nested non-error fields and keeps useful diagnostics', redactsNestedDetails);

/** Keep unsupported values from leaking details through a fallback string conversion. */
function masksUnsupportedCauses()
{
  const failure = Symbol('PRIVATE_DESCRIPTION');
  expect(logCauseSchema.parse(failure)).toBe(REDACTED_VALUE);
}

it('uses the shared redaction marker for unsupported causes', masksUnsupportedCauses);
