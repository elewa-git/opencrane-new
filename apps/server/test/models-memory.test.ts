import { expect, it } from 'vitest';
import { gatewayConfig } from '../../../libs/models/main/src/admission/gateway.ts';
import { renderGatewayConfiguration } from '@opencrane/tools-catalogue/gateway/renderer';
import { publicationDigest } from '../../../libs/models/main/src/publication.ts';
import { memoryModelRoute } from '../src/models-memory.ts';

function registersMemoryBeforeAndAfterPublication() {
  const environment = { MEMORY_MCP_UPSTREAM: '127.0.0.1:8080',
    MEMORY_MCP_GENERATION: 'server-instance' };
  const memoryRoute = memoryModelRoute(environment)!;
  expect(memoryRoute).toMatchObject({ serverId: 'memory', connectionId: 'server',
    upstream: '127.0.0.1:8080', generation: 'server-instance',
    revisionHeader: 'x-opencrane-mcp-revision' });
  const settings = { port: 3100, readinessPort: 3101, decisionUrl: 'http://127.0.0.1:3102',
    dispatchUrl: 'http://127.0.0.1:3105', issuer: 'test', keyFile: '/absent/test-key', memoryRoute };
  const startup = { ...settings, mcpRoutes: [memoryRoute] };
  const initial = gatewayConfig(startup);
  expect(initial.routes).toContainEqual(expect.objectContaining({ name: 'mcp-memory-server' }));
  const saved = { changeRef: 'publish-empty', generation: 1, rendererVersion: '1', members: [] };
  const record = { ...saved, recordDigest: publicationDigest(saved) };
  const updated = renderGatewayConfiguration(record, settings);
  expect(updated.configBytes.toString()).toContain('mcp-memory-server');
}

it('retains the configured Memory route at startup and after a catalogue replacement',
  registersMemoryBeforeAndAfterPublication);

function refusesIncompleteMemoryConfiguration() {
  expect(memoryModelRoute({})).toBeUndefined();
  function withoutGeneration() {
    memoryModelRoute({ MEMORY_MCP_UPSTREAM: '127.0.0.1:8080' });
  }
  function withoutUpstream() {
    memoryModelRoute({ MEMORY_MCP_GENERATION: 'server-instance' });
  }
  expect(withoutGeneration).toThrow('Memory delivery configuration incomplete');
  expect(withoutUpstream).toThrow('Memory delivery configuration incomplete');
}

it('requires both the destination and backend generation', refusesIncompleteMemoryConfiguration);
