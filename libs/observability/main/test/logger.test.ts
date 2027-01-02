/** @file Check the records a service writes after serialisation and redaction. */
import { afterEach, assert, describe, it, vi } from 'vitest';
import { z } from 'zod';

import { memorySink } from '@opencrane/logging-fixture';
import { runWithContext } from '@opencrane/observability-context';

import { createLogger } from '../src/logger.ts';
import { recordingLogger } from './recording-logger.ts';

/** Restore the configured log level between examples. */
function restoreEnvironment()
{
  vi.unstubAllEnvs();
}

afterEach(restoreEnvironment);

/** Check the standard Pino representation of a JavaScript exception. */
const serialisedError = z.object({ type: z.string(), message: z.string(), stack: z.string() });

/** Keep the expected wire type separate from the exception that supplies the data. */
const typeErrorName = 'TypeError';

/** Read both lines to check the boundary between a normal record and an error. */
function writeLines()
{
  const { logger, lines } = recordingLogger();
  const info = { example: 1 };
  const failure = { err: new TypeError('boom') };
  logger.info(info, 'hello');
  logger.error(failure, 'handler.failed');

  const records = lines();
  assert.lengthOf(records, 2);
  const [first, second] = records;
  assert.isDefined(first);
  const expected = { name: 'test', level: 30, msg: 'hello', example: 1 };
  assert.include(first, expected);

  const err = serialisedError.parse(second?.['err']);
  const details = { type: typeErrorName, message: 'boom' };
  assert.include(err, details);
  assert.include(err.stack, 'boom');
}

/** Check the complete output for each synthetic secret supplied in the request. */
function redactHeaders()
{
  const { logger, text } = recordingLogger();
  const fields = {
    req: { headers: { authorization: 'Bearer SECRET_AUTH', cookie: 'session=SECRET_COOKIE' } },
    user: { password: 'SECRET_PW', apiKey: 'SECRET_AK' },
    api_key: 'SECRET_API_KEY',
    headers: { 'x-api-key': 'SECRET_X_API_KEY', 'proxy-authorization': 'Basic SECRET_PROXY' },
  };
  logger.info(fields, 'k');

  const output = text();
  assert.notInclude(output, 'SECRET_');
  assert.include(output, '"authorization":"[Redacted]"');
}

/** Check application properties after the error serialiser has expanded them. */
function redactError()
{
  const { logger, lines, text } = recordingLogger();
  const data = {
    config: { headers: { authorization: 'Bearer SECRET_RUNHANDLER' } },
    apiKey: 'SECRET_RH_APIKEY',
    statusCode: 502,
  };
  const err = Object.assign(new Error('openfga write failed'), data);
  const fields = { err };
  logger.error(fields, 'handler.failed');

  assert.notInclude(text(), 'SECRET_');
  const [failure] = lines();
  const readable = z.object({ message: z.string(), statusCode: z.number() });
  const result = readable.parse(failure?.['err']);
  const expected = { message: 'openfga write failed', statusCode: 502 };
  assert.deepEqual(result, expected);
}

/** Include the static fields Pino attaches before the caller supplies a message. */
function redactChildBindings()
{
  const { logger, text } = recordingLogger();
  const credentials = { token: 'SECRET_BINDING', 'x-api-key': 'SECRET_CHILD_KEY' };
  const child = logger.child(credentials);
  child.info('child event');
  const nestedCredentials = { clientSecret: 'SECRET_GRANDCHILD' };
  const grandchild = child.child(nestedCredentials);
  grandchild.info('grandchild event');
  const safe = { a: 1 };
  const other = logger.child(safe);
  const bindings = { password: 'SECRET_SETBINDINGS' };
  other.setBindings(bindings);
  other.info('after setBindings');

  assert.notInclude(text(), 'SECRET_');
}

/** Supply an instance with enumerable fields to the logger. */
class Credentials
{
  password = 'SECRET_CLASS';
  user = 'alice';
}

/** Supply private request details from a Pino serialiser. */
function requestDetails()
{
  return { headers: { authorization: 'Bearer SECRET_SER' }, url: '/x?token=SECRET_SER_URL' };
}

/** Supply a private token only after JSON serialisation begins. */
function viewDetails()
{
  return { token: 'SECRET_TOJSON', visible: 1 };
}

/** Verify the safe fields that survive a mix of serialisers on one record. */
function redactSerialisedValues()
{
  const options = { serializers: { req: requestDetails } };
  const { logger, lines, text } = recordingLogger(options);
  const data = {
    creds: new Credentials(),
    view: { toJSON: viewDetails },
    req: {},
    input_tokens: 120,
    secretRef: 'secrets/acme-odoo',
    code: 404,
  };
  logger.info(data, 'k');

  assert.notInclude(text(), 'SECRET_');
  const [record] = lines();
  const readable = z.object({
    creds: z.object({ user: z.string() }),
    view: z.object({ visible: z.number() }),
    input_tokens: z.number(),
    secretRef: z.string(),
    code: z.number(),
  });
  const expected = {
    creds: { user: 'alice' },
    view: { visible: 1 },
    input_tokens: 120,
    secretRef: 'secrets/acme-odoo',
    code: 404,
  };
  assert.deepEqual(readable.parse(record), expected);
}

/** Check every part of the text, including the stack added by the error serialiser. */
function redactQueries()
{
  const { logger, text } = recordingLogger();
  logger.info('Route GET:/nope?token=SECRET_B404&code=SECRET_CODE not found');
  logger.info('callback %s', '/cb?access_token=SECRET_FMT');
  const failure = new Error('fetch failed for https://x.test/y?refresh_token=SECRET_ERR');
  logger.error(failure);

  const output = text();
  assert.notInclude(output, 'SECRET_');
  assert.include(output, 'Route GET:/nope not found');
}

/** Exercise the final line check through the different ways Pino receives data. */
function redactionCases()
{
  it(
    'redacts headers, password/token/apiKey, api_key, x-api-key and proxy-authorization ' +
    'wherever a call puts them',
    redactHeaders,
  );
  it(
    'redacts a secret carried on an Error as a property, which a formatter-based ' +
    'redactor never saw (found leaking from runHandler)',
    redactError,
  );
  it(
    'redacts a secret given to logger.child() (also a child of a child) and to setBindings: ' +
    'pino skips formatters for child bindings',
    redactChildBindings,
  );
  it(
    'redacts class instances, objects with toJSON and custom serializer output, and ' +
    'keeps usage counts and secret references',
    redactSerialisedValues,
  );
  it(
    'redacts query-string secrets in the message, in printf-style arguments, and ' +
    'in an error message and stack',
    redactQueries,
  );
}

/** Separate lines written inside and outside the same request. */
function includeContext()
{
  const { logger, lines } = recordingLogger();

  /** Write a line with the active request id and silo. */
  function recordRequest()
  {
    logger.info({}, 'inside scope');
  }

  const request = { requestId: 'req_9', extra: { silo: 'acme' } };
  runWithContext(request, recordRequest);
  logger.info({}, 'outside scope');
  const [inside, outside] = lines();
  assert.isDefined(inside);
  assert.isDefined(outside);
  const expected = { request_id: 'req_9', silo: 'acme' };
  assert.include(inside, expected);
  assert.isUndefined(outside['request_id']);
  assert.isUndefined(outside['silo']);
}

/** Check caller settings, service settings and the fallback level in turn. */
function selectLevel()
{
  const sink = memorySink();
  const output = { destination: sink.stream };
  vi.stubEnv('LOG_LEVEL', 'warn');
  const fromEnv = createLogger('test', output);
  assert.strictEqual(fromEnv.level, 'warn');
  fromEnv.info('should be dropped');
  fromEnv.warn('should appear');
  const records = sink.lines();
  assert.lengthOf(records, 1);
  assert.strictEqual(records[0]?.['msg'], 'should appear');

  const options = { ...output, level: 'debug' };
  const explicit = createLogger('test', options);
  assert.strictEqual(explicit.level, 'debug');

  vi.stubEnv('LOG_LEVEL', undefined);
  const fallback = createLogger('test', output);
  assert.strictEqual(fallback.level, 'info');
}

/** Verify the logger with the same options and output shape a service uses. */
function loggerCases()
{
  it(
    'writes one JSON line per record with the name, level and message, and turns ' +
    'an err field into {type, message, stack}',
    writeLines,
  );
  describe('redaction on the finished line', redactionCases);
  it('merges the active request context into every line written inside its scope', includeContext);
  it(
    'defaults the level to LOG_LEVEL, then to info, and lets a caller override it explicitly',
    selectLevel,
  );
}

describe('createLogger', loggerCases);
