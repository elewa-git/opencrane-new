/** @file Check placement, credentials and availability of the private permission service. */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chartValues, renderChart, renderedResources } from './chart-render-fixture.mjs';

const service = 'approver';
const deployment = 'Deployment/approver';
const port = 43010;
const rolePrefix = 'personal-key-approval-';
const mountPath = '/run/personal-approval';
const settings = [
  ['PERSONAL_APPROVAL_CA_FILE', 'ca.crt'],
  ['PERSONAL_APPROVAL_CERT_FILE', 'tls.crt'],
  ['PERSONAL_APPROVAL_KEY_FILE', 'tls.key'],
];

/** Look up a setting once and refuse duplicate or missing definitions. */
function setting(container, name)
{
  const matches = [];
  for (const item of container.env)
  {
    if (item.name === name)
      matches.push(item);
  }
  assert.equal(matches.length, 1, name);
  return matches[0];
}

/** Retain independent replica counts and stop all checks while the operator changes the release. */
function scaleApprover()
{
  const values = chartValues();
  values.approver = { replicas: 3 };
  values.adminApi = { replicas: 2 };
  const resources = renderedResources(values);
  const workload = resources.get(deployment);
  assert.ok(workload);
  assert.equal(workload.spec.replicas, 3);
  assert.equal(resources.get('Deployment/admin-api').spec.replicas, 2);
  assert.equal(resources.get('Deployment/server').spec.replicas, 1);
  const pod = workload.spec.template.spec;
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.containers.length, 1);
  const [approver] = pod.containers;
  assert.equal(approver.name, service);
  assert.equal(approver.image, values.images.server);
  const command = ['node', '--experimental-strip-types', 'apps/approver/src/personal-main.ts'];
  assert.deepEqual(approver.command, command);
  assert.equal(approver.readinessProbe.tcpSocket.port, port);
  const address = setting(approver, 'PERSONAL_APPROVAL_POD_IP');
  assert.equal(address.valueFrom.fieldRef.fieldPath, 'status.podIP');
  values.pilotUpdatePaused = true;
  const paused = renderedResources(values, ['--is-upgrade']);
  assert.equal(paused.get(deployment).spec.replicas, 0);
}

/** Reject disabled, fractional and out-of-range replica counts before contacting Kubernetes. */
function invalidReplicas()
{
  for (const replicas of [0, -1, 1.25, 2147483648, 'three'])
  {
    const values = chartValues();
    values.approver = { replicas };
    const rendered = renderChart(values);
    assert.notEqual(rendered.status, 0);
    assert.match(rendered.stderr, /Approver replicas/u);
  }
}

/** Limit ingress to the Pod that currently hosts the Gateway client, on the TLS port alone. */
function privateIngress()
{
  const resources = renderedResources(chartValues());
  const endpoint = resources.get('Service/approver');
  assert.ok(endpoint);
  assert.equal(endpoint.spec.type, 'ClusterIP');
  assert.deepEqual(endpoint.spec.selector, { app: service });
  assert.deepEqual(endpoint.spec.ports, [{ port, targetPort: port }]);
  const policy = resources.get('NetworkPolicy/approver').spec;
  assert.deepEqual(policy.podSelector.matchLabels, { app: service });
  assert.deepEqual(policy.policyTypes, ['Ingress']);
  const from = [{ podSelector: { matchLabels: { app: 'server' } } }];
  const ports = [{ protocol: 'TCP', port }];
  assert.deepEqual(policy.ingress, [{ from, ports }]);
}

/** Allow read access to stored events without the writer, key store, SQL or sign-in credentials. */
function readOnlyInputs()
{
  const values = chartValues();
  const resources = renderedResources(values);
  const workload = resources.get(deployment);
  assert.ok(workload);
  const pod = workload.spec.template.spec;
  const [container] = pod.containers;
  assert.equal(container.envFrom, undefined);
  const keys = [];
  for (const item of container.env)
  {
    const ref = item.valueFrom?.secretKeyRef;
    if (ref)
    {
      assert.equal(ref.name, values.secrets.runtime);
      keys.push(ref.key);
    }
  }
  keys.sort();
  assert.deepEqual(keys, [
    'NATS_URL', 'OPENFGA_API_URL', 'OPENFGA_MODEL_ID', 'OPENFGA_STORE_ID', 'SILO_ID',
  ]);
  const files = [];
  for (const volume of pod.volumes)
  {
    assert.ok(volume.secret?.items);
    if (volume.secret.secretName.startsWith(rolePrefix))
      continue;
    for (const item of volume.secret.items)
      files.push(item.key);
  }
  files.sort();
  assert.deepEqual(files, [
    'OWNER_BOOTSTRAP_READY', 'ca.crt', 'projection.crt', 'projection.key', 'projection.seed',
  ]);
  assert.equal(setting(container, 'NATS_INBOX_PREFIX').value, '_INBOX.projection');
  assert.equal(setting(container, 'NATS_NKEY_SEED_FILE').value, '/run/opencrane/files/projection.seed');
  assert.equal(pod.initContainers.length, 1);
  assert.deepEqual(pod.initContainers[0].volumeMounts, [
    { name: 'binding', mountPath: '/run/opencrane', readOnly: true },
  ]);
}

/** Account for every consumer of a private role, including init containers and batch jobs. */
function owners(resources)
{
  const mounted = [];
  for (const [name, resource] of resources)
  {
    const template = resource.spec?.jobTemplate?.spec.template ?? resource.spec?.template;
    const pod = template?.spec;
    if (!pod)
      continue;
    const roles = new Map();
    for (const volume of pod.volumes ?? [])
    {
      const secret = volume.secret;
      if (!secret?.secretName.startsWith(rolePrefix))
        continue;
      const items = [];
      for (const [, file] of settings)
        items.push({ key: file, path: file });
      assert.deepEqual(secret.items, items);
      assert.equal(secret.defaultMode, 0o440);
      roles.set(volume.name, secret.secretName);
    }
    for (const container of [...pod.initContainers ?? [], ...pod.containers])
    {
      for (const item of container.envFrom ?? [])
        assert.ok(!item.secretRef?.name.startsWith(rolePrefix));
      for (const mount of container.volumeMounts ?? [])
      {
        if (!roles.has(mount.name))
          continue;
        assert.equal(mount.readOnly, true);
        assert.equal(mount.mountPath, mountPath);
        for (const [variable, file] of settings)
          assert.equal(setting(container, variable).value, mountPath + '/' + file);
        const namespace = setting(container, 'PERSONAL_APPROVAL_NAMESPACE');
        assert.equal(namespace.valueFrom.fieldRef.fieldPath, 'metadata.namespace');
        assert.equal(setting(container, 'PERSONAL_APPROVAL_PORT').value, String(port));
        mounted.push([name, container.name, roles.get(mount.name)]);
      }
    }
  }
  mounted.sort();
  return mounted;
}

/** Require the two matching identities on installation, renewal and rollback. */
function roleOwnership()
{
  const values = chartValues();
  const revision = 'b'.repeat(24);
  for (const suffix of ['', '-' + revision])
  {
    if (suffix)
    {
      values.personalApprovalRevision = revision;
      values.personalApprovalFingerprint = 'a'.repeat(64);
    }
    for (const flags of [[], ['--is-upgrade']])
    {
      const resources = renderedResources(values, flags);
      assert.deepEqual(owners(resources), [
        [deployment, service, rolePrefix + 'approver' + suffix],
        ['Deployment/server', 'models', rolePrefix + 'agent-gateway' + suffix],
      ]);
    }
  }
}

/** A read-only restore must start without private role files or an approval listener. */
function readOnlyRestore()
{
  const values = chartValues();
  values.pilotRestore = { enabled: true, backupId: 'saved-backup' };
  const resources = renderedResources(values);
  assert.equal(resources.has(deployment), false);
  assert.deepEqual(owners(resources), []);
}

test('Approver scales independently and stops during a paused update', scaleApprover);
test('Approver rejects invalid replica counts', invalidReplicas);
test('Approver accepts private traffic only from the Pod hosting Gateway', privateIngress);
test('Approver receives the projection identity and the minimum runtime settings', readOnlyInputs);
test('only Gateway and Approver receive the matching private roles', roleOwnership);
test('read-only restore omits the personal approval exchange', readOnlyRestore);
