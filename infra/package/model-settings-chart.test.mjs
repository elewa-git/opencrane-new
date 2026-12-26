import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatcherHandlerNames } from '@opencrane/handlers/dispatcher/handlers';
import { modelRuntimeSettings } from './model-settings.ts';
import { chartValues, renderChart, renderedResources } from './chart-render-fixture.mjs';

function carriesGeneratedModelSettingsWithoutChangingBootstrap() {
  const values = chartValues();
  const original = renderedResources(values);
  const modelMode = { mode: 'stub' };
  const settings = modelRuntimeSettings(modelMode);
  settings['NEXT_REQUIRED_MODEL_SETTING'] = 'new-release-default';
  values.models = { mode: 'stub' };
  values.runtimeSettings = settings;
  const updated = renderedResources(values, ['--is-upgrade']);
  const containers = updated.get('Deployment/server').spec.template.spec.containers;
  function isModels(container) {
    return container.name === 'models';
  }
  const models = containers.find(isModels);
  const environment = {};
  for (const setting of models.env) {
    environment[setting.name] = setting.value;
  }
  for (const [name, value] of Object.entries(settings)) {
    assert.equal(environment[name], value, `Render the release's model setting ${name}`);
  }
  const runtimeSource = [{ secretRef: { name: values.secrets.runtime } }];
  assert.deepEqual(models.envFrom, runtimeSource);
  assert.deepEqual(updated.get('Job/bootstrap'), original.get('Job/bootstrap'));
}

test('the update carries all generated model settings and keeps the finished bootstrap Job unchanged',
  carriesGeneratedModelSettingsWithoutChangingBootstrap);

const settlementPort = 43005;
const settlementUrl = 'http://server:43005';
const listenerSetting = 'BUDGET_SETTLEMENT_PORT';
const dispatchSetting = 'TOOL_DISPATCH_PORT';
const dispatcherSetting = 'BUDGET_SETTLEMENT_URL';

/** Include init containers, projection sidecars, bootstrap and backup jobs in the isolation check. */
function settlementSettings(resources, name)
{
  const settings = [];
  for (const [resourceName, resource] of resources) {
    const pod = resource.spec?.jobTemplate?.spec?.template ?? resource.spec?.template;
    if (!pod)
      continue;

    const containers = [...pod.spec.initContainers ?? [], ...pod.spec.containers];
    for (const container of containers) {
      for (const entry of container.env ?? []) {
        if (entry.name === name)
          settings.push([resourceName, container.name, entry.value]);
      }
    }
  }
  return settings;
}

function isolatesBudgetSettings()
{
  for (const mode of ['stub', 'provider']) {
    const values = chartValues();
    values.models = { mode };
    const shared = modelRuntimeSettings(values.models);
    assert.equal(Object.hasOwn(shared, listenerSetting), false);
    assert.equal(Object.hasOwn(shared, dispatchSetting), false);
    assert.equal(Object.hasOwn(shared, dispatcherSetting), false);
    for (const upgrade of [false, true]) {
      if (upgrade)
        values.runtimeSettings = shared;
      const flags = upgrade ? ['--is-upgrade'] : [];
      const resources = renderedResources(values, flags);
      checkDispatcher(resources, shared);
      const maintenancePorts = settlementSettings(resources, 'GATEWAY_MAINTENANCE_PORT');
      const maintenanceUrls = settlementSettings(resources, 'GATEWAY_MAINTENANCE_URL');
      assert.deepEqual(maintenancePorts, [['Deployment/server', 'models', '43007']]);
      assert.deepEqual(maintenanceUrls, [
        ['Deployment/worker-dispatcher', 'worker', 'http://server:43007'],
      ]);
      for (const [resource] of settlementSettings(resources, 'MODEL_DECISION_URL'))
        assert.equal(resource.startsWith('Deployment/worker-'), false);
      const dispatchPorts = settlementSettings(resources, dispatchSetting);
      assert.deepEqual(dispatchPorts, [['Deployment/server', 'models', '43006']]);
      const ports = settlementSettings(resources, listenerSetting);
      const urls = settlementSettings(resources, dispatcherSetting);
      assert.deepEqual(ports, [['Deployment/server', 'models', '43005']]);
      assert.deepEqual(urls, [['Deployment/worker-dispatcher', 'worker', settlementUrl]]);
    }
  }
}

test('only Budget receives a listener port and only the dispatcher receives its settlement URL',
  isolatesBudgetSettings);

function refusesSharedSettlement()
{
  for (const name of [listenerSetting, dispatcherSetting]) {
    const values = chartValues();
    values.runtimeSettings = { [name]: 'untrusted' };
    const rendered = renderChart(values);
    assert.notEqual(rendered.status, 0);
    assert.match(rendered.stderr, /Budget settlement must stay out of shared runtime settings/u);
  }
}

test('a shared chart override cannot widen access to Budget settlement', refusesSharedSettlement);

function refusesSharedDispatchPort()
{
  const values = chartValues();
  values.runtimeSettings = { [dispatchSetting]: '43007' };
  const rendered = renderChart(values);
  assert.notEqual(rendered.status, 0);
  assert.match(rendered.stderr, /Tool dispatch must stay out of shared runtime settings/u);
}

test('tool dispatch stays private to the models container', refusesSharedDispatchPort);

function limitsBudgetIngress()
{
  const values = chartValues();
  const resources = renderedResources(values);
  const service = resources.get('Service/server').spec;
  assert.equal(service.type, 'ClusterIP');
  assert.equal(service.externalIPs, undefined);
  const pod = resources.get('Deployment/server').spec.template;
  assert.deepEqual(pod.metadata.labels, service.selector);
  const ports = [];
  for (const port of service.ports) {
    ports.push([port.port, port.targetPort]);
    assert.equal(port.nodePort, undefined);
  }
  assert.deepEqual(ports, [[8080, 8080], [43000, 43000], [43001, 43001], [43005, 43005], [43007, 43007]]);
  const containers = pod.spec.containers;
  const listeners = [];
  for (const container of containers) {
    for (const port of container.ports ?? []) {
      if (port.containerPort === settlementPort)
        listeners.push([container.name, port.hostPort]);
    }
  }
  assert.deepEqual(listeners, [['models', undefined]]);

  const dispatcher = resources.get('Deployment/worker-dispatcher').spec.template;
  const policy = resources.get('NetworkPolicy/server').spec;
  assert.deepEqual(policy.podSelector, { matchLabels: service.selector });
  assert.deepEqual(policy.policyTypes, ['Ingress']);
  const existing = [];
  for (const port of [8080, 43000, 43001, 43002, 43003]) {
    existing.push({ protocol: 'TCP', port });
  }
  const allowed = { podSelector: { matchLabels: { app: 'worker-dispatcher' } } };
  assert.deepEqual(dispatcher.metadata.labels, allowed.podSelector.matchLabels);
  const reactions = { from: [allowed], ports: [
    { protocol: 'TCP', port: settlementPort }, { protocol: 'TCP', port: 43007 },
  ] };
  assert.deepEqual(policy.ingress, [{ ports: existing }, reactions]);
}

test('only the local dispatcher can reach Budget settlement on the private Server service',
  limitsBudgetIngress);

/** Use the actual launch command and subscription selector for fresh and upgraded dispatchers. */
function checkDispatcher(resources, shared)
{
  const deployment = resources.get('Deployment/worker-dispatcher');
  const containers = deployment.spec.template.spec.containers;
  function dispatches(container)
  {
    return container.name === 'worker';
  }

  const worker = containers.find(dispatches);
  assert.deepEqual(worker.command, ['node', 'infra/package/worker.mjs', 'dispatcher']);
  const environment = { ...shared };
  delete environment.MODEL_DECISION_URL;
  for (const setting of worker.env) {
    if (setting.value !== undefined)
      environment[setting.name] = setting.value;
  }
  const registered = dispatcherHandlerNames(environment);
  const settlement = 'settle-budget';
  const dream = 'dream-memory';
  assert.ok(registered.includes(settlement));
  assert.ok(registered.includes(dream));
  const withoutBudget = { ...environment };
  delete withoutBudget[dispatcherSetting];
  const approvals = dispatcherHandlerNames(withoutBudget);
  assert.equal(approvals.includes(settlement), false);
  assert.ok(approvals.includes(dream));
  const withoutMaintenance = { ...environment };
  delete withoutMaintenance.GATEWAY_MAINTENANCE_URL;
  const budgets = dispatcherHandlerNames(withoutMaintenance);
  assert.ok(budgets.includes(settlement));
  assert.equal(budgets.includes(dream), false);
}

function refusesSharedPreparation()
{
  for (const name of ['GATEWAY_MAINTENANCE_PORT', 'GATEWAY_MAINTENANCE_URL'])
  {
    const values = chartValues();
    values.runtimeSettings = { [name]: 'untrusted' };
    const rendered = renderChart(values);
    assert.notEqual(rendered.status, 0);
    assert.match(rendered.stderr, /Memory preparation must stay out of shared runtime settings/u);
  }
}

test('the chart rejects shared Memory preparation ports and addresses', refusesSharedPreparation);
