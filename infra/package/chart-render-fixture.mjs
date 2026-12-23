import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseAllDocuments } from 'yaml';

export function chartValues() {
  const digest = 'a'.repeat(64);
  const images = {};
  const secrets = {};
  for (const name of ['server', 'web', 'postgres', 'nats', 'openfga', 'computer', 'objects', 'scanner']) {
    images[name] = `example.invalid/${name}@sha256:${digest}`;
  }
  for (const name of ['runtime', 'runtimeFiles', 'postgres', 'nats', 'openfga', 'bootstrap', 'objects', 'scanner']) {
    secrets[name] = `chart-test-${name.toLowerCase()}`;
  }
  const exposure = { ingress: false, loadBalancer: false, funnel: false };
  return { chartVersion: '0.1.0', images, secrets, exposure,
    scanner: { approvedSha: 'c'.repeat(64) } };
}

export function cnpgValues() {
  const values = chartValues();
  values.postgres = {
    mode: 'cnpg', operatorContract: '1.30',
    superuserSecret: 'cnpg-superuser', applicationSecret: 'cnpg-projection',
  };
  values.images.postgres = `example.invalid/cnpg-postgres:17.6@sha256:${'b'.repeat(64)}`;
  return values;
}

export function clusterValues() {
  const values = chartValues();
  values.natsCluster = {
    enabled: true, renderOnly: true, routeCASecret: 'route-issuer',
    peerCertificateSecrets: ['route-peer-0', 'route-peer-1', 'route-peer-2'],
  };
  return values;
}

export function renderChart(values, chart = 'infra/package/chart', flags = []) {
  const options = { encoding: 'utf8', input: JSON.stringify(values) };
  const args = ['template', 'chart-test', chart,
    '--namespace', 'cluster-test', '--values', '-', ...flags];
  const result = spawnSync('helm', args, options);
  assert.equal(result.error, undefined);
  return result;
}

export function renderedResources(values, flags = []) {
  const result = renderChart(values, 'infra/package/chart', flags);
  assert.equal(result.status, 0, result.stderr);
  return chartResources(result.stdout);
}

export function chartResources(render) {
  const resources = new Map();
  for (const document of parseAllDocuments(render)) {
    assert.deepEqual(document.errors, []);
    const resource = document.toJS();
    resources.set(`${resource.kind}/${resource.metadata.name}`, resource);
  }
  return resources;
}

export async function originalChartRender(values) {
  const directory = await mkdtemp(join(tmpdir(), 'original-package-chart-'));
  try {
    const baseline = '8b5e2dec78f1ba6769a12662848fa6c640068471';
    const args = ['archive', baseline, 'infra/package/chart'];
    const archive = spawnSync('git', args);
    assert.equal(archive.status, 0, 'The original chart must be available in repository history');
    const extractionArgs = ['-x', '-C', directory];
    const extractionOptions = { input: archive.stdout };
    const extracted = spawnSync('tar', extractionArgs, extractionOptions);
    assert.equal(extracted.status, 0, 'The original chart must be extracted without changes');
    const chart = join(directory, 'infra/package/chart');
    const result = renderChart(values, chart);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  } finally {
    const cleanup = { recursive: true, force: true };
    await rm(directory, cleanup);
  }
}
