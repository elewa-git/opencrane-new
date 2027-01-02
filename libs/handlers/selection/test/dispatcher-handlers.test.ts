/** @file Check how the dispatcher selects jobs for the services available to this installation. */
import { assert, it } from 'vitest';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';

/** Keep the names that an existing installation expects when no optional worker is enabled. */
const defaults = [
  'update-openfga', 'seed-ownership', 'confirm-ownership', 'seed-model-grants',
  'check-hosted-image', 'prepare-gateway-configuration', 'seed-provider-default',
  'create-assistant', 'claim-computer', 'cleanup-departure', 'stop-budget-turns',
  'complete-welcome',
];

function selectsDefaultHandlers()
{
  const empty = dispatcherHandlerNames({});
  const settings = { PERSONAL_KEY_DIRECTORY: '   ' };
  const noDirectory = dispatcherHandlerNames(settings);
  assert.deepEqual(empty, defaults);
  assert.deepEqual(noDirectory, defaults);
}

it('leaves the default workers in dispatch order when the key directory is blank',
  selectsDefaultHandlers);

function selectsConfiguredHandlers()
{
  const settings = {
    PERSONAL_KEY_DIRECTORY: 'private',
    MEMORY_KEY_DIRECTORY: 'memory',
    CONNECTION_CUSTODY_FILE: 'connections',
    BUDGET_SETTLEMENT_URL: 'http://budget',
    GATEWAY_MAINTENANCE_URL: 'http://gateway',
    MCP_KUBE_NAMESPACE: 'tools',
  };
  const configured = dispatcherHandlerNames(settings);
  const expected = [
    ...defaults, 'prepare-personal-key', 'cleanup-connection', 'cleanup-memory',
    'settle-budget', 'dream-memory', 'stop-mcp-instance',
  ];
  assert.deepEqual(configured, expected);
}

function honoursCleanupAvailability()
{
  const settings = { CONNECTION_CUSTODY_FILE: 'connections' };
  const unavailable = dispatcherHandlerNames(settings, false);
  const available = dispatcherHandlerNames({}, true);
  assert.notInclude(unavailable, 'cleanup-connection');
  assert.include(available, 'cleanup-connection');
}

it('adds configured handlers to the default list in dispatch order', selectsConfiguredHandlers);
it('uses the worker’s explicit check for connection cleanup', honoursCleanupAvailability);

const jobs = { Settle: 'settle-budget', Prepare: 'dream-memory' } as const;

function selectsSettlementIndependently()
{
  const budget = { BUDGET_SETTLEMENT_URL: 'http://budget' };
  const maintenance = { GATEWAY_MAINTENANCE_URL: 'http://gateway' };
  const budgetJobs = dispatcherHandlerNames(budget);
  const maintenanceJobs = dispatcherHandlerNames(maintenance);
  assert.include(budgetJobs, jobs.Settle);
  assert.notInclude(budgetJobs, jobs.Prepare);
  assert.include(maintenanceJobs, jobs.Prepare);
  assert.notInclude(maintenanceJobs, jobs.Settle);
}

it('routes saved charges independently of Memory preparation', selectsSettlementIndependently);

function refusesDirectMaintenance()
{
  const approver = { MODEL_DECISION_URL: 'http://decision' };
  const missing = { GATEWAY_MAINTENANCE_URL: '   ' };
  assert.notInclude(dispatcherHandlerNames(approver), jobs.Prepare);
  assert.notInclude(dispatcherHandlerNames(missing), jobs.Prepare);
}

it('never starts Memory preparation from an Approver address or a blank gateway address',
  refusesDirectMaintenance);
