import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { assert, expect, it } from 'vitest';
import { maxRequestBodyBytes, readBody, readSignedBytes, requireConnectedClient }
  from '../src/decision-request-body.ts';

/** Feed the same bytes that Node supplies to the private listener without opening a port. */
function request(...chunks: Buffer[]): IncomingMessage
{
  const message = new IncomingMessage(new Socket());
  for (const chunk of chunks)
    message.push(chunk);
  message.push(null);
  return message;
}

/** Keep the exact spelling of numbers and keys used to verify a signed command. */
async function preservesRequest()
{
  const text = ' {"z":1.2300,"a":"€"} ';
  const bytes = Buffer.from(text);
  const split = bytes.indexOf('€') + 1;
  const message = request(bytes.subarray(0, split), bytes.subarray(split));
  const checked = await readBody(message);
  assert.strictEqual(checked, text);
}

/** Reject a decoded stream even if the resulting text would be valid JSON. */
async function refusesText()
{
  const message = request(Buffer.from('{}'));
  message.setEncoding('utf8');
  const decoded = expect(readBody(message));
  await decoded.rejects.toThrow('Invalid request');
}

/** Do not replace an invalid UTF-8 sequence with a different character. */
async function refusesInvalidEncoding()
{
  const text = request(Buffer.from([34, 0xff, 34]));
  const invalid = expect(readBody(text));
  await invalid.rejects.toThrow(TypeError);
}

/** Refuse an ambiguous key before any route can make a different choice. */
async function refusesDuplicateKey()
{
  const ambiguous = request(Buffer.from('{"a":1,"a":2}'));
  const duplicates = expect(readBody(ambiguous));
  await duplicates.rejects.toThrow('Invalid or ambiguous JSON');
}

/** An optional body may be empty. It must still be valid JSON if anything was sent. */
async function checksEmptyBody()
{
  const empty = await readBody(request(), true);
  assert.strictEqual(empty, '');
  const missing = expect(readBody(request()));
  await missing.rejects.toThrow('Invalid or ambiguous JSON');
  const whitespace = request(Buffer.from(' '));
  const blank = expect(readBody(whitespace, true));
  await blank.rejects.toThrow('Invalid or ambiguous JSON');
}

/** Count bytes before decoding so a multibyte character cannot bypass the limit. */
async function checksBodyLimit()
{
  const prefix = '"€"';
  const exact = prefix + ' '.repeat(maxRequestBodyBytes - Buffer.byteLength(prefix));
  const bytes = Buffer.from(exact);
  const checked = await readBody(request(bytes));
  assert.strictEqual(checked, exact);
  const larger = request(bytes, Buffer.from([0xff]));
  const oversized = expect(readBody(larger));
  await oversized.rejects.toThrow('Request too large');
}

it('keeps the original bytes of a checked private command', preservesRequest);
it('refuses an already decoded request', refusesText);
it('refuses invalid UTF-8', refusesInvalidEncoding);
it('refuses duplicate properties', refusesDuplicateKey);
it('accepts an empty request only where the route allows it', checksEmptyBody);
it('applies the request byte limit before decoding', checksBodyLimit);

function disconnectedCaller()
{
  const message = request();
  const response = new ServerResponse(message);

  function beforeHold()
  {
    requireConnectedClient(message, response);
  }
  assert.doesNotThrow(beforeHold);
  message.socket.destroy();
  assert.throws(beforeHold, 'Decision client disconnected');
}

function closedReply()
{
  const message = request();
  const response = new ServerResponse(message);

  function beforeHold()
  {
    requireConnectedClient(message, response);
  }
  response.destroy();
  assert.throws(beforeHold, 'Decision client disconnected');
}

it('refuses a hold after the caller disconnects', disconnectedCaller);
it('refuses a hold after the reply closes', closedReply);

/** Forward only the exact bytes of one complete command, even when a character spans chunks. */
async function signedBytes()
{
  const original = Buffer.from(' {"b":"€","a":1.00} ');
  const split = original.indexOf('€') + 1;
  const pieces = request(original.subarray(0, split), original.subarray(split));
  assert.deepEqual(await readSignedBytes(pieces), original);

  const marker = Buffer.from([0xef, 0xbb, 0xbf]);
  const marked = Buffer.concat([marker, original]);
  const invalid = Buffer.from([34, 0xff, 34]);
  const trailing = Buffer.concat([original, Buffer.from([0])]);
  const repeated = Buffer.concat([original, original]);
  const oversized = Buffer.alloc(maxRequestBodyBytes + 1, 32);
  for (const bytes of [marked, invalid, trailing, repeated, oversized])
  {
    const result = expect(readSignedBytes(request(bytes)));
    await result.rejects.toThrow();
  }

  // Preserve the old text decoder for routes which do not forward the bytes.
  assert.strictEqual(await readBody(request(marked)), original.toString());
}

it('forwards exact JSON bytes and refuses malformed or additional bytes', signedBytes);
