/** @file Check the private Memory route before and after a gateway catalogue change. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';

import { gatewayConfig } from '@opencrane/models/gateway';
import { renderGatewayConfiguration } from '@opencrane/tools-catalogue/gateway/renderer';
import { publicationDigest } from '@opencrane/tools-review/publication';

import { memoryModelRoute } from '../../src/models/launch/models-memory.ts';

/** Check both renderers preserve the private route when no public tools remain. */
function registersMemoryBeforeAndAfterPublication()
{
  const environment = { MEMORY_MCP_UPSTREAM: '127.0.0.1:8080',
    MEMORY_MCP_GENERATION: 'server-instance' };
  const memoryRoute = memoryModelRoute(environment);
  assert.ok(memoryRoute);
  const route = expect(memoryRoute);
  route.toMatchObject({ serverId: 'memory', connectionId: 'server',
    upstream: '127.0.0.1:8080', generation: 'server-instance',
    revisionHeader: 'x-opencrane-mcp-revision' });
  const settings = { port: 3100, readinessPort: 3101, decisionUrl: 'http://127.0.0.1:3102',
    dispatchUrl: 'http://127.0.0.1:3105', issuer: 'test', keyFile: '/absent/test-key', memoryRoute };
  const startup = { ...settings, mcpRoutes: [memoryRoute] };
  const initial = gatewayConfig(startup);
  const routeName = 'mcp-memory-server';
  const routes = expect(initial.routes);
  routes.toContainEqual(expect.objectContaining({ name: routeName }));
  const saved = { changeRef: 'publish-empty', generation: 1, rendererVersion: '1', members: [] };
  const record = { ...saved, recordDigest: publicationDigest(saved) };
  const updated = renderGatewayConfiguration(record, settings);
  const rendered = expect(updated.configBytes.toString());
  rendered.toContain(routeName);
}

it('retains the configured Memory route at startup and after a catalogue replacement',
  registersMemoryBeforeAndAfterPublication);

/** Distinguish an absent route from an incomplete destination. */
function refusesIncompleteMemoryConfiguration()
{
  assert.equal(memoryModelRoute({}), undefined);
  /** Simulate a destination without a backend generation. */
  function withoutGeneration()
  {
    memoryModelRoute({ MEMORY_MCP_UPSTREAM: '127.0.0.1:8080' });
  }
  /** Simulate a generation without a destination. */
  function withoutUpstream()
  {
    memoryModelRoute({ MEMORY_MCP_GENERATION: 'server-instance' });
  }
  const incomplete = 'Memory delivery configuration incomplete';
  const generation = expect(withoutGeneration);
  const upstream = expect(withoutUpstream);
  generation.toThrow(incomplete);
  upstream.toThrow(incomplete);
}

it('requires both the destination and backend generation', refusesIncompleteMemoryConfiguration);
