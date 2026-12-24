/** @file Verify the bytes that a remote tool can return to a computer. */
import { assert, it } from 'vitest';

import { requireRemoteReply } from '../src/reply.ts';
import { requireRemoteRevision } from '../src/revision.ts';

const mime = 'application/json';
const raw = '{"jsonrpc":"2.0","id":9,"method":"tools/call"}';

function retainsBytes()
{
  const bytes = Buffer.from('{ "jsonrpc":"2.0", "id":9, "result":{"score":3.00} }');
  assert.strictEqual(requireRemoteReply(bytes, mime, raw), bytes);
}

function refusesMismatchedId()
{
  const bytes = Buffer.from('{"jsonrpc":"2.0","id":"9","result":{}}');
  function read()
  {
    return requireRemoteReply(bytes, mime, raw);
  }
  assert.throws(read, 'Remote reply unavailable');
}

function omitsErrorDetails()
{
  const bytes = Buffer.from(
    '{"jsonrpc":"2.0","id":9,"error":{"code":42,"message":"private","data":[9,{"key":true}]}}',
  );
  const result = requireRemoteReply(bytes, mime, raw);
  const safe = '{"jsonrpc":"2.0","id":9,"error":{"code":-32603,"message":"Remote tool error"}}';
  assert.equal(result.toString(), safe);
}

function omitsCredentialInId()
{
  const sent = '{"jsonrpc":"2.0","id":"fixture-value","method":"tools/call"}';
  const bytes = Buffer.from('{"jsonrpc":"2.0","id":"fixture-value","result":{}}');
  const result = requireRemoteReply(bytes, mime, sent, 'fixture-value');
  const safe = '{"jsonrpc":"2.0","id":null,"error":{"code":-32603,"message":"Remote tool error"}}';
  assert.equal(result.toString(), safe);
}

function checksRevision()
{
  const advertised = '{"capabilities":{"experimental":{"io.opencrane/expectedRevision":{}}}}';
  requireRemoteRevision(advertised);
  for (const missing of [undefined, '{}', '{', '{"capabilities":{"experimental":[]}}'])
  {
    function read()
    {
      requireRemoteRevision(missing);
    }
    assert.throws(read, 'Remote MCP revision unavailable');
  }
}

it('returns the original result bytes for the right request', retainsBytes);
it('rejects a reply that changes the request ID type', refusesMismatchedId);
it('keeps remote error messages and data private', omitsErrorDetails);
it('omits a credential copied into the request ID', omitsCredentialInId);
it('requires the remote revision capability', checksRevision);

function refusesDuplicateCapabilities()
{
  const repeated = '"io.opencrane/expectedRevision":{}';
  const ambiguous = '{"capabilities":{"experimental":{' + repeated + ',' + repeated + '}}}';
  function check()
  {
    requireRemoteRevision(ambiguous);
  }
  assert.throws(check, 'Remote MCP revision unavailable');
}

function refusesInvalidError()
{
  const bytes = Buffer.from('{"jsonrpc":"2.0","id":9,"error":{"code":"no","message":"bad"}}');
  function read()
  {
    return requireRemoteReply(bytes, mime, raw);
  }
  assert.throws(read);
}

it('applies the same revision check at dispatch as during catalogue refresh', refusesDuplicateCapabilities);
it('rejects an error with a non-numeric code', refusesInvalidError);
