/** @file Check the published tool route before a gateway can use it as a destination. */
import { assert, it } from 'vitest';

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
