/** @file Keep both personal preparation and the final permit on the same unmodified tool path. */
import { assert, it } from 'vitest';

import { decisionRoute, toolPermissionTarget } from '../src/admission/decision-turn-token.ts';

const memory = '/authorize/mcp/memory/server';
const prefix = '/authorize/mcp/';
const refusal = 'Unknown MCP route';
const destination = { Gateway: 'gateway' } as const;
const gateway = { kind: destination.Gateway };

function exactNames()
{
  const target = toolPermissionTarget(memory);
  assert.deepEqual(target, { serverId: 'memory', connectionId: 'server' });
  const serverId = 'One-Server_3';
  const connectionId = 'A_b-9';
  const path = prefix + serverId + '/' + connectionId;
  assert.deepEqual(toolPermissionTarget(path), { serverId, connectionId });
  const longId = 'a'.repeat(201);
  const longPath = prefix + longId + '/id';
  assert.deepEqual(toolPermissionTarget(longPath), { serverId: longId, connectionId: 'id' });
}

it('preserves case and the exact names supplied to both tool checks', exactNames);

function rejectPath(url: string | undefined)
{
  function parseRequest()
  {
    return toolPermissionTarget(url);
  }

  assert.throws(parseRequest, Error, refusal);
}

function malformedNames()
{
  const invalid = [
    '', 'one', 'one/', '/two', 'one//two', 'one/two/', 'one/two/three',
    'one/two?revision=1', 'one/two#fragment', 'one/two\n', 'one/two ',
    'one/../two', 'one/..', 'one./two', 'one%2Ftwo/three', 'one/%41',
    'münchen/two', 'one/二', 'one\\two/three', 'one/\0two', 'one/+two',
  ];
  for (const suffix of invalid)
  {
    const url = prefix + suffix;
    assert.deepEqual(decisionRoute(url, undefined), gateway);
    rejectPath(url);
  }
}

it('routes malformed tool requests for refusal without decoding or normalising them', malformedNames);

function otherPaths()
{
  const outside = [
    undefined, '', '/authorize/mcp', '/AUTHORIZE/mcp/one/two', '//authorize/mcp/one/two',
    'https://example.test/authorize/mcp/one/two', '/authorize%2Fmcp/one/two',
  ];
  for (const url of outside)
  {
    assert.isUndefined(decisionRoute(url, undefined));
    rejectPath(url);
  }
}

it('rejects missing and unrelated routes before reading the selected account', otherPaths);
