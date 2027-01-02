import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';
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
      const commandPorts = settlementSettings(resources, 'GATEWAY_COMMAND_PORT');
      const commandUrls = settlementSettings(resources, 'GATEWAY_COMMAND_URL');
      assert.deepEqual(commandPorts, [['Deployment/server', 'models', '43008']]);
      assert.deepEqual(commandUrls, [['Deployment/server', 'server', 'http://127.0.0.1:43008']]);
      const approver = settlementSettings(resources, 'MODEL_DECISION_URL');
      if (!upgrade)
        assert.deepEqual(approver, []);
      for (const [, , address] of approver)
        assert.equal(address, '');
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
  assert.deepEqual(ports, [[8080, 8080], [43000, 43000], [43005, 43005], [43007, 43007]]);
  const containers = pod.spec.containers;
  const listeners = [];
  for (const container of containers) {
    for (const port of container.ports ?? []) {
      assert.notEqual(port.containerPort, 43001);
      assert.notEqual(port.containerPort, 43008);
      assert.notEqual(port.containerPort, 43009);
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
  for (const port of [8080, 43000, 43002, 43003]) {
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
  assert.equal(environment.MODEL_DECISION_URL, undefined);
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

/** Check both first installation and Helm updates with reused configuration. */
function protectsCommandRoutes()
{
  for (const key of ['GATEWAY_COMMAND_PORT', 'GATEWAY_COMMAND_URL']) {
    const values = chartValues();
    values.runtimeSettings = { [key]: 'untrusted' };
    for (const flags of [[], ['--is-upgrade']]) {
      const rendered = renderChart(values, 'infra/package/chart', flags);
      assert.notEqual(rendered.status, 0);
      assert.match(rendered.stderr, /Gateway commands must stay out of shared runtime settings/u);
    }
  }
}

test('a chart override cannot redirect private Gateway commands', protectsCommandRoutes);

/** Confirm that an upgrade cannot inherit the obsolete address from an installed Secret. */
function masksLegacyApproverAddress()
{
  const values = chartValues();
  values.runtimeSettings = { MODEL_DECISION_URL: 'http://outside.invalid:43001' };
  const redirected = renderChart(values, 'infra/package/chart', ['--is-upgrade']);
  assert.notEqual(redirected.status, 0);
  const legacy = 'http://server:43001';
  values.runtimeSettings = { MODEL_DECISION_URL: legacy };
  const original = renderChart(values);
  assert.notEqual(original.status, 0);
  const resources = renderedResources(values, ['--is-upgrade']);
  let checked = 0;
  for (const [resourceName, resource] of resources) {
    if (resourceName === 'Job/bootstrap')
      continue;
    const pod = resource.spec?.jobTemplate?.spec?.template ?? resource.spec?.template;
    if (!pod)
      continue;
    for (const container of [...pod.spec.initContainers ?? [], ...pod.spec.containers]) {
      let shared = false;
      for (const source of container.envFrom ?? []) {
        if (source.secretRef?.name === values.secrets.runtime)
          shared = true;
      }
      if (!shared)
        continue;
      const addresses = [];
      for (const item of container.env ?? []) {
        if (item.name === 'MODEL_DECISION_URL')
          addresses.push(item.value);
      }
      assert.deepEqual(addresses, [''], resourceName + '/' + container.name);
      checked++;
    }
  }
  assert.ok(checked > 2);
}

test('upgrades mask the old Approver address in every current service', masksLegacyApproverAddress);

const roleSettings = [
  ['GATEWAY_KEY_CHECK_CA_FILE', 'ca.crt'],
  ['GATEWAY_KEY_CHECK_CERT_FILE', 'tls.crt'],
  ['GATEWAY_KEY_CHECK_KEY_FILE', 'tls.key'],
];
const rolePath = '/run/gateway-key-check';
const roleNames = ['gateway-key-check-server', 'gateway-key-check-agent-gateway'];

function checksKeyMounts(resources, restore)
{
  const mounted = [];
  const roles = [];
  for (const [resourceName, resource] of resources) {
    const pod = resource.spec?.jobTemplate?.spec?.template ?? resource.spec?.template;
    if (!pod)
      continue;
    const volumes = new Map();
    for (const volume of pod.spec.volumes ?? []) {
      const secret = volume.secret;
      if (!roleNames.includes(secret?.secretName))
        continue;
      const files = [];
      for (const [, file] of roleSettings)
        files.push({ key: file, path: file });
      assert.equal(resourceName, 'Deployment/server');
      assert.equal(secret.defaultMode, 0o440);
      assert.deepEqual(secret.items, files);
      roles.push(secret.secretName);
      volumes.set(volume.name, secret.secretName);
    }
    const containers = [...pod.spec.initContainers ?? [], ...pod.spec.containers];
    for (const container of containers) {
      for (const source of container.envFrom ?? [])
        assert(!roleNames.includes(source.secretRef?.name));
      for (const mount of container.volumeMounts ?? []) {
        if (!volumes.has(mount.name))
          continue;
        assert.equal(mount.mountPath, rolePath);
        assert.equal(mount.readOnly, true);
        mounted.push([container.name, volumes.get(mount.name)]);
      }
    }
  }
  const expected = [['server', roleNames[0]], ['models', roleNames[1]]];
  assert.deepEqual(roles, restore ? [] : roleNames);
  assert.deepEqual(mounted, restore ? [] : expected);
}

function verifiesKeyCheckBoundaries()
{
  const deployment = 'Deployment/server';
  for (const restore of [false, true]) {
    for (const flags of [[], ['--is-upgrade']]) {
      const values = chartValues();
      values.pilotRestore = { enabled: restore, backupId: 'fixture' };
      const resources = renderedResources(values, flags);
      const url = settlementSettings(resources, 'GATEWAY_KEY_CHECK_URL');
      const port = settlementSettings(resources, 'GATEWAY_KEY_CHECK_PORT');
      assert.deepEqual(url, restore ? [] : [[deployment, 'server', 'https://127.0.0.1:43009']]);
      assert.deepEqual(port, restore ? [] : [[deployment, 'models', '43009']]);
      for (const [setting, file] of roleSettings) {
        const path = rolePath + '/' + file;
        const expected = [[deployment, 'server', path], [deployment, 'models', path]];
        assert.deepEqual(settlementSettings(resources, setting), restore ? [] : expected);
      }
      checksKeyMounts(resources, restore);
    }
  }
}

test('only Server and Agent Gateway receive their own role for key checks',
  verifiesKeyCheckBoundaries);

function rejectsSharedKeySettings()
{
  const keys = ['GATEWAY_KEY_CHECK_PORT', 'GATEWAY_KEY_CHECK_URL'];
  for (const [setting] of roleSettings)
    keys.push(setting);
  for (const key of keys) {
    const values = chartValues();
    values.runtimeSettings = { [key]: 'untrusted' };
    for (const flags of [[], ['--is-upgrade']]) {
      const rendered = renderChart(values, 'infra/package/chart', flags);
      assert.notEqual(rendered.status, 0);
      assert.match(rendered.stderr, /key check settings must stay out of shared/u);
    }
  }
  for (const name of roleNames) {
    const values = chartValues();
    values.secrets.runtimeFiles = name;
    const rendered = renderChart(values);
    assert.notEqual(rendered.status, 0);
    assert.match(rendered.stderr, /key checks require dedicated Secrets/u);
    const linked = chartValues();
    linked.models = { mode: 'provider', chatGptLinkSecret: name };
    const link = renderChart(linked);
    assert.notEqual(link.status, 0);
    assert.match(link.stderr, /key checks require dedicated Secrets/u);
  }
}

test('role aliases and shared settings cannot redirect a personal key check', rejectsSharedKeySettings);

function usesVersionedRoles()
{
  const revision = '1'.repeat(24);
  const values = chartValues();
  values.keyCheckRevision = revision;
  values.keyCheckFingerprint = 'a'.repeat(64);
  const resources = renderedResources(values, ['--is-upgrade']);
  const pod = resources.get('Deployment/server').spec.template.spec;
  const names = [];
  for (const volume of pod.volumes) {
    const role = volume.secret?.secretName;
    if (role?.startsWith('gateway-key-check-'))
      names.push(role);
  }
  assert.deepEqual(names, [roleNames[0] + '-' + revision, roleNames[1] + '-' + revision]);
  values.secrets.runtimeFiles = names[0];
  assert.notEqual(renderChart(values).status, 0);
  values.secrets.runtimeFiles = roleNames[1];
  assert.notEqual(renderChart(values).status, 0);
  values.secrets.runtimeFiles = 'chart-test-runtimefiles';
  for (const invalid of [null, 7, 'unreviewed', '../other', 'a'.repeat(25)]) {
    values.keyCheckRevision = invalid;
    assert.notEqual(renderChart(values).status, 0);
  }
  values.keyCheckRevision = revision;
  delete values.keyCheckFingerprint;
  assert.notEqual(renderChart(values).status, 0);
}

test('a certificate revision selects both Secret names and refuses aliases', usesVersionedRoles);


/** Require the installer’s pinned roles and refuse aliases through shared settings. */
function keepsApprovalPrivate()
{
  const version = 'b'.repeat(24);
  const values = chartValues();
  values.personalApprovalFingerprint = 'a'.repeat(64);
  values.personalApprovalRevision = version;
  for (const flags of [[], ['--is-upgrade']])
  {
    const release = renderChart(values, 'infra/package/chart', flags);
    assert.equal(release.status, 0, release.stderr);
    const names = ['personal-key-approval-agent-gateway', 'personal-key-approval-approver'];
    for (const name of names)
    {
      assert.ok(release.stdout.includes(`secretName: ${name}-${version}\n`));
      assert.equal(release.stdout.includes(`secretName: ${name}\n`), false);
      for (const suffix of ['', '-' + version])
      {
        const shared = chartValues();
        shared.secrets.runtime = name + suffix;
        const result = renderChart(shared, 'infra/package/chart', flags);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /key checks require dedicated Secrets/u);
      }
    }
    const shared = chartValues();
    shared.runtimeSettings = { PERSONAL_APPROVAL_KEY_FILE: '/untrusted' };
    const settings = renderChart(shared, 'infra/package/chart', flags);
    assert.notEqual(settings.status, 0);
    assert.match(settings.stderr, /key check settings must stay out of shared/u);
  }
  for (const invalid of [null, 7, '../other', 'a'.repeat(25)])
  {
    values.personalApprovalRevision = invalid;
    assert.notEqual(renderChart(values).status, 0);
  }
  values.personalApprovalRevision = version;
  values.personalApprovalFingerprint = 'wrong';
  assert.notEqual(renderChart(values).status, 0);
  delete values.personalApprovalFingerprint;
  assert.notEqual(renderChart(values).status, 0);
}

test('pin both approval identities and exclude them from shared settings', keepsApprovalPrivate);

/** Require Helm to refuse a private keyring even in a release that starts no writers. */
function rejectCustodyOverride(values, flags, setting)
{
  const runtimeSettings = { [setting]: '/untrusted/example' };
  const configured = { ...values, runtimeSettings };
  const result = renderChart(configured, 'infra/package/chart', flags);
  assert.notEqual(result.status, 0, setting);
  assert.match(result.stderr, /custody settings must stay out of shared/u);
  assert.equal(result.stderr.includes(runtimeSettings[setting]), false);
}

function protectsCustodyOnEveryRender()
{
  const examples = [
    'CONNECTION_CUSTODY_FILE', 'CONNECTION_CUSTODY_SOCKET', 'CUSTODY_PROXY_PORT',
    'CONNECTION_KEYRING_FILE', 'connection-custody.json', 'private-key-ring.json',
  ];
  const values = chartValues();
  const upgrade = ['--is-upgrade'];
  const paused = { ...values, pilotUpdatePaused: true };
  const pilotRestore = { enabled: true, backupId: 'fixture' };
  const restoring = { ...values, pilotRestore };
  for (const setting of examples)
  {
    rejectCustodyOverride(values, [], setting);
    rejectCustodyOverride(values, upgrade, setting);
    rejectCustodyOverride(paused, upgrade, setting);
    rejectCustodyOverride(restoring, [], setting);
    rejectCustodyOverride(restoring, upgrade, setting);
  }
}

await test('private connection custody cannot enter shared Helm settings', protectsCustodyOnEveryRender);
