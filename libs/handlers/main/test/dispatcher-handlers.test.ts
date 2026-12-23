import { expect, it } from 'vitest';
import { dispatcherHandlerNames } from '@opencrane/handlers';

function selectsConfiguredHandlers() {
  const settings = {
    PERSONAL_KEY_DIRECTORY: 'private',
    MEMORY_KEY_DIRECTORY: 'memory',
    CONNECTION_CUSTODY_FILE: 'connections',
    MODEL_DECISION_URL: 'http://localhost',
    MCP_KUBE_NAMESPACE: 'tools',
  };
  const defaults = dispatcherHandlerNames({});
  const configured = dispatcherHandlerNames(settings);
  expect(configured).toEqual([
    ...defaults, 'prepare-personal-key', 'cleanup-connection', 'cleanup-memory',
    'settle-budget', 'dream-memory', 'stop-mcp-instance',
  ]);
}

function honoursCleanupAvailability() {
  const settings = { CONNECTION_CUSTODY_FILE: 'connections' };
  expect(dispatcherHandlerNames(settings, false)).not.toContain('cleanup-connection');
  expect(dispatcherHandlerNames({}, true)).toContain('cleanup-connection');
}

it('adds configured handlers to the default list in dispatch order', selectsConfiguredHandlers);
it('uses the worker’s explicit check for connection cleanup', honoursCleanupAvailability);
