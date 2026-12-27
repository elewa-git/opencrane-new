/** @file Check the published tool route before a gateway can use it as a destination. */
import { assert, it } from 'vitest';

import { isBuiltInMemory, memoryPreparation } from '../src/memory.ts';
import { mcpDispatchRouteSchema } from '../src/route.ts';

const destination = {
  serverId: 'memory',
  connectionId: 'server',
  upstream: 'memory.internal:9001',
};

/** Allow both a basic destination and the versioned route used by Memory. */
function acceptsConfiguredRoute()
{
  const memory = {
    ...destination,
    generation: 'v2',
    revisionHeader: 'x-opencrane-mcp-revision',
  } as const;
  assert.deepEqual(mcpDispatchRouteSchema.parse(destination), destination);
  assert.deepEqual(mcpDispatchRouteSchema.parse(memory), memory);
}

/** Keep hostnames, connection identifiers and the revision header in their own fields. */
function refusesInvalidDestination()
{
  const invalid = [
    { serverId: '' },
    { connectionId: 'other/path' },
    { upstream: ':9001' },
    { upstream: 'host' },
    { upstream: 'https://host:9001' },
    { generation: 'bad generation' },
    { revisionHeader: 'authorization' },
    { locator: 'https://other.example' },
  ];
  for (const replacement of invalid)
  {
    const route = { ...destination, ...replacement };
    const result = mcpDispatchRouteSchema.safeParse(route);
    assert.isFalse(result.success);
  }
}

it('accepts a host and port with optional Memory revision settings', acceptsConfiguredRoute);
it('refuses invalid identifiers, ambiguous destinations and unrecognised fields',
  refusesInvalidDestination);

/** Reject incomplete, unrelated and remote routes before asking Approver to sign. */
function refusesUnboundPreparation()
{
  const configured = { ...destination, generation: 'current' };
  const refused = [
    destination,
    { ...configured, connectionId: 'member' },
    { ...configured, serverId: 'other' },
    { ...configured, upstream: 'memory:9001/other' },
    { ...configured, locator: 'https://other.invalid' },
  ];
  for (const route of refused)
  {
    const bind = memoryPreparation([route]);
    assert.throws(bind);
  }
}

it('prepares Memory only on a versioned local route', refusesUnboundPreparation);

/** Keep the longer Memory permit lifetime exclusive to the built-in connection. */
function recognisesMemoryConnection()
{
  assert.isTrue(isBuiltInMemory(destination));
  assert.isFalse(isBuiltInMemory({ serverId: 'memory', connectionId: 'other' }));
  assert.isFalse(isBuiltInMemory({ serverId: 'other', connectionId: 'server' }));
  assert.isFalse(isBuiltInMemory({ serverId: 'memory', connectionId: null }));
  assert.isFalse(isBuiltInMemory({ serverId: null, connectionId: 'server' }));
}

it('requires both identifiers for the built-in Memory policy', recognisesMemoryConnection);
