/** @file Check how the dispatcher selects jobs for the services available to this installation. */
import { assert, expect, it } from 'vitest';
import { dispatcherHandlerNames } from '@opencrane/handlers';

function selectsConfiguredHandlers() {
  const settings = {
    PERSONAL_KEY_DIRECTORY: 'private',
    MEMORY_KEY_DIRECTORY: 'memory',
    CONNECTION_CUSTODY_FILE: 'connections',
    BUDGET_SETTLEMENT_URL: 'http://budget',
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

const jobs = { Settle: 'settle-budget', Prepare: 'dream-memory' } as const;

function selectsSettlementIndependently()
{
  const budget = { BUDGET_SETTLEMENT_URL: 'http://budget' };
  const maintenance = { MODEL_DECISION_URL: 'http://decision' };
  const budgetJobs = dispatcherHandlerNames(budget);
  const maintenanceJobs = dispatcherHandlerNames(maintenance);
  assert.include(budgetJobs, jobs.Settle);
  assert.notInclude(budgetJobs, jobs.Prepare);
  assert.include(maintenanceJobs, jobs.Prepare);
  assert.notInclude(maintenanceJobs, jobs.Settle);
}

it('routes saved charges independently of Memory preparation', selectsSettlementIndependently);
