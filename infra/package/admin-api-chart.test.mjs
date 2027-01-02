/** @file Check the Admin API's independent deployment, reachability and credential boundaries. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chartValues, renderChart, renderedResources } from './chart-render-fixture.mjs';

const admin = 'admin-api';
const servicePort = 8080;

/** Retrieve just one service's container, without assuming deployment order. */
function adminPod(resources)
{
  const deployment = resources.get('Deployment/admin-api');
  assert.ok(deployment);
  assert.deepEqual(deployment.spec.selector.matchLabels, { app: admin });
  const pod = deployment.spec.template.spec;
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.containers.length, 1);
  assert.equal(pod.containers[0].name, admin);
  return pod;
}

/** Save independent replica settings and keep the existing Web Server count. */
function independentReplicas()
{
  const values = chartValues();
  values.adminApi = { replicas: 3 };
  const resources = renderedResources(values);
  const pod = adminPod(resources);
  assert.equal(resources.get('Deployment/admin-api').spec.replicas, 3);
  assert.equal(resources.get('Deployment/server').spec.replicas, 1);
  const [container] = pod.containers;
  assert.equal(container.image, values.images.server);
  assert.deepEqual(container.command, ['node', '--experimental-strip-types', 'apps/admin-api/src/main.ts']);
  assert.equal(container.readinessProbe.tcpSocket.port, servicePort);
  const settings = new Map();
  for (const item of container.env)
    settings.set(item.name, item);
  assert.equal(settings.get('ADMIN_API_POD_IP').valueFrom.fieldRef.fieldPath, 'status.podIP');
  assert.equal(settings.get('PORT').value, String(servicePort));
}

/** Do not place an administrator's settings route or its credentials on a public Service. */
function webOnly()
{
  const resources = renderedResources(chartValues());
  const service = resources.get('Service/admin-api');
  assert.equal(service.spec.type, 'ClusterIP');
  assert.deepEqual(service.spec.selector, { app: admin });
  assert.deepEqual(service.spec.ports, [{ port: servicePort, targetPort: servicePort }]);
  const policy = resources.get('NetworkPolicy/admin-api').spec;
  assert.deepEqual(policy.podSelector.matchLabels, { app: admin });
  assert.deepEqual(policy.policyTypes, ['Ingress']);
  const from = [{ podSelector: { matchLabels: { app: 'web' } } }];
  const ports = [{ protocol: 'TCP', port: servicePort }];
  assert.deepEqual(policy.ingress, [{ from, ports }]);
}

/** Exclude agent keys, worker accounts, provider credentials and the login exchange secret. */
function minimalCredentials()
{
  const resources = renderedResources(chartValues());
  const pod = adminPod(resources);
  const [container] = pod.containers;
  assert.equal(container.envFrom, undefined);
  const keys = new Set();
  for (const entry of container.env)
  {
    const reference = entry.valueFrom?.secretKeyRef;
    if (reference)
      keys.add(reference.key);
  }
  for (const key of ['OIDC_COOKIE_SECRET', 'OIDC_EXPECTED_ORG_ID', 'SILO_ID',
    'DATABASE_URL', 'NATS_URL', 'OPENFGA_MODEL_ID', 'OPENFGA_STORE_ID'])
    assert.ok(keys.has(key), key);
  for (const key of ['HANDLER_DATABASE_URL', 'PROJECTION_DATABASE_URL', 'OIDC_CLIENT_SECRET_ENV_VAR',
    'DEV_OIDC_CLIENT_SECRET', 'TOKEN_SIGNING_KEY_FILE', 'PROVIDER_SECRETS_DIR'])
    assert.equal(keys.has(key), false, key);
  const files = [];
  for (const volume of pod.volumes)
  {
    assert.ok(volume.secret?.items);
    for (const entry of volume.secret.items)
      files.push(entry.key);
  }
  files.sort();
  assert.deepEqual(files, ['OWNER_BOOTSTRAP_READY', 'ca.crt', 'command.crt', 'command.key', 'command.seed']);
}

/** A paused update must stop the setter even when more than one replica normally runs. */
function pausedUpdate()
{
  const values = chartValues();
  values.pilotUpdatePaused = true;
  values.adminApi = { replicas: 3 };
  const upgrade = ['--is-upgrade'];
  const resources = renderedResources(values, upgrade);
  assert.equal(resources.get('Deployment/admin-api').spec.replicas, 0);
}

test('scale the permission setter separately from Web Server', independentReplicas);
test('only Web can reach the internal Admin API service', webOnly);
test('the Admin API Pod receives only its required inputs', minimalCredentials);
test('hold all setters during a paused upgrade', pausedUpdate);

/** Reject values that Kubernetes could truncate or interpret as a disabled setter. */
function invalidReplicas()
{
  for (const replicas of [0, -1, 1.25, 2147483648, 'three'])
  {
    const values = chartValues();
    values.adminApi = { replicas };
    const render = renderChart(values);
    assert.equal(render.status, 1);
    assert.match(render.stderr, /Admin API replicas/u);
  }
}

test('reject invalid permission setter counts before rollout', invalidReplicas);
