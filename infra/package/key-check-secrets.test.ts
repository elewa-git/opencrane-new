/** @file Check that an interrupted package install can finish without changing either TLS role. */
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { ensureKeyCheckSecrets, upgradeKeyCheckSecrets } from './key-check-secrets.ts';
import type { immutableSecret } from './immutable-secret.ts';

const server = 'gateway-key-check-server';
const gateway = 'gateway-key-check-agent-gateway';
const cleanup = { recursive: true, force: true };
const interrupted = 'Interrupted between roles';

type ImmutablePackageSecret = ReturnType<typeof immutableSecret>;
type Stored = Omit<ImmutablePackageSecret, 'immutable'> & { immutable: boolean };

function cluster(directory: string)
{
  const secrets = new Map<string, Stored>();
  const created: string[] = [];
  async function read(name: string): Promise<string>
  {
    const found = secrets.get(name);
    if (!found)
      return '';
    return JSON.stringify(found);
  }
  async function create(secret: ImmutablePackageSecret): Promise<void>
  {
    const name = secret.metadata.name;
    assert(!secrets.has(name));
    created.push(name);
    secrets.set(name, secret);
  }
  async function install()
  {
    await ensureKeyCheckSecrets(directory, read, create);
  }
  return { read, create, install, secrets, created };
}

async function resumesProvisioning()
{
  const root = await mkdtemp(join(tmpdir(), 'package-credentials-'));
  try
  {
    const fixture = cluster(root);
    async function interrupt(secret: ImmutablePackageSecret)
    {
      if (secret.metadata.name === gateway)
        throw new Error(interrupted);
      await fixture.create(secret);
    }
    await assert.rejects(ensureKeyCheckSecrets(root, fixture.read, interrupt), /Interrupted/u);
    assert.deepEqual(fixture.created, [server]);
    await fixture.install();
    await fixture.install();
    assert.deepEqual(fixture.created, [server, gateway]);
    assert.deepEqual(await readdir(root), []);
    const keys = ['ca.crt', 'tls.crt', 'tls.key'];
    for (const name of fixture.created)
    {
      const secret = fixture.secrets.get(name)!;
      assert.equal(secret.immutable, true);
      const names = Object.keys(secret.data);
      names.sort();
      assert.deepEqual(names, keys);
    }
    const client = fixture.secrets.get(server)!.data;
    const endpoint = fixture.secrets.get(gateway)!.data;
    assert(client['ca.crt'] === endpoint['ca.crt']);
    assert(client['tls.key'] !== endpoint['tls.key']);
    fixture.secrets.delete(gateway);
    await assert.rejects(fixture.install());
    assert.deepEqual(fixture.created, [server, gateway]);
    assert.deepEqual(await readdir(root), []);
  }
  finally
  {
    await rm(root, cleanup);
  }
}

test('finish a partial Secret write, reuse both roles and leave no host copy', resumesProvisioning);

async function rejectsInvalidSecrets()
{
  const root = await mkdtemp(join(tmpdir(), 'package-credentials-'));
  try
  {
    const fixture = cluster(root);
    const other = cluster(root);
    await fixture.install();
    await other.install();
    const client = fixture.secrets.get(server)!;
    const endpoint = fixture.secrets.get(gateway)!;
    const foreign = other.secrets.get(server)!;
    const wrongRole = { ...client, data: endpoint.data };
    const extraKey = { ...client, data: { ...client.data, 'ca.key': 'cHJpdmF0ZQ==' } };
    const mutable = { ...client, immutable: false };
    const extraCa = { ...client, data: { ...client.data } };
    const first = Buffer.from(client.data['ca.crt']!, 'base64');
    const second = Buffer.from(foreign.data['ca.crt']!, 'base64');
    const bundle = Buffer.concat([first, second]);
    extraCa.data['ca.crt'] = bundle.toString('base64');
    endpoint.data['ca.crt'] = extraCa.data['ca.crt'];
    await assert.rejects(fixture.install());
    fixture.secrets.set(server, extraCa);
    await assert.rejects(fixture.install());
    endpoint.data['ca.crt'] = client.data['ca.crt']!;
    for (const substitution of [foreign, wrongRole, extraKey, mutable])
    {
      fixture.secrets.set(server, substitution);
      await assert.rejects(fixture.install());
    }
    assert.deepEqual(fixture.created, [server, gateway]);
  }
  finally
  {
    await rm(root, cleanup);
  }
}

test('refuse a substituted role or issuer without replacing either Secret', rejectsInvalidSecrets);

async function refusesUntrustedRevision()
{
  const root = await mkdtemp(join(tmpdir(), 'key-check-revision-'));
  const original = Date.now;
  const other = cluster(root);
  try
  {
    const fixture = cluster(root);
    const revision = await ensureKeyCheckSecrets(root, fixture.read, fixture.create);
    await other.install();
    const first = fixture.secrets.get(server)!;
    const second = fixture.secrets.get(gateway)!;
    fixture.secrets.set(server, other.secrets.get(server)!);
    fixture.secrets.set(gateway, other.secrets.get(gateway)!);
    await assert.rejects(upgradeKeyCheckSecrets(root, fixture.read, fixture.create, revision));
    fixture.secrets.clear();
    await assert.rejects(upgradeKeyCheckSecrets(root, fixture.read, fixture.create, revision));
    fixture.secrets.set(server, first);
    fixture.secrets.set(gateway, second);
    const bytes = Buffer.from(first.data['tls.crt']!, 'base64');
    const certificate = new X509Certificate(bytes);
    const expiry = certificate.validToDate.getTime();
    const halfHour = 30 * 60 * 1000;
    function duringMaintenance()
    {
      return expiry - halfHour;
    }
    Date.now = duringMaintenance;
    await assert.rejects(upgradeKeyCheckSecrets(root, fixture.read, fixture.create, revision),
      /rollback/u);
    function afterExpiry()
    {
      return expiry + halfHour;
    }
    Date.now = afterExpiry;
    await assert.rejects(upgradeKeyCheckSecrets(root, fixture.read, fixture.create, revision));
    assert.deepEqual(fixture.created, [server, gateway]);
  }
  finally
  {
    Date.now = original;
    await rm(root, cleanup);
  }
}

test('never renew a substituted, missing, nearly expired or expired pinned pair',
  refusesUntrustedRevision);
