/** @file Check that an interrupted package install can finish without changing either TLS role. */
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  ensureKeyCheckSecrets, personalApprovalSecrets, upgradeKeyCheckSecrets,
} from './key-check-secrets.ts';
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

const approvalGateway = 'personal-key-approval-agent-gateway';
const approvalListener = 'personal-key-approval-approver';
const namespace = 'opencrane-package-2';
const instance = 'initial-namespace-id';

/** Resume a partial write without sharing any of the submission CA, leaf certificates or keys. */
async function approvalInstallation()
{
  const root = await mkdtemp(join(tmpdir(), 'approval-pair-'));
  try
  {
    const fixture = cluster(root);
    const pair = personalApprovalSecrets(namespace, instance);
    const { read, create } = fixture;
    await fixture.install();
    async function interrupt(secret: ImmutablePackageSecret)
    {
      if (secret.metadata.name === approvalListener)
        throw new Error(interrupted);
      await create(secret);
    }

    await assert.rejects(pair.install(root, read, interrupt), /Interrupted/u);
    assert.deepEqual(fixture.created, [server, gateway, approvalGateway]);
    const pinned = await pair.install(root, read, create);
    const resumed = await pair.install(root, read, create);
    assert.deepEqual(resumed, pinned);
    assert.match(pinned.personalApprovalFingerprint, /^[a-f0-9]{64}$/u);
    assert.deepEqual(fixture.created, [server, gateway, approvalGateway, approvalListener]);
    const initial = fixture.secrets.get(gateway);
    const client = fixture.secrets.get(approvalGateway);
    const listener = fixture.secrets.get(approvalListener);
    assert(initial && client && listener);
    const fields = ['ca.crt', 'tls.crt', 'tls.key'];
    for (const role of [client, listener])
    {
      assert.equal(role.immutable, true);
      const actual = Object.keys(role.data);
      actual.sort();
      assert.deepEqual(actual, fields);
      for (const field of fields)
        assert(initial.data[field] !== role.data[field]);
    }
    assert.equal(client.data['ca.crt'], listener.data['ca.crt']);
    assert(client.data['tls.key'] !== listener.data['tls.key']);
    assert.equal(await pair.readPinned(read, {}), undefined);
    const adopted = await pair.upgrade(root, read, create, {});
    assert.equal(adopted.personalApprovalFingerprint, pinned.personalApprovalFingerprint);
    assert.deepEqual(await pair.upgrade(root, read, create, pinned), adopted);
    assert.equal(fixture.created.length, 4);
  }
  finally
  {
    await rm(root, cleanup);
  }
}

test('resumes an independent immutable approval pair without replacing submission', approvalInstallation);

/** No caller can replace a pinned or partly written pair by picking another service or revision. */
async function refusedApproval()
{
  const root = await mkdtemp(join(tmpdir(), 'wrong-approval-'));
  try
  {
    const fixture = cluster(root);
    const pair = personalApprovalSecrets(namespace, instance);
    const { read, create } = fixture;
    const active = await pair.install(root, read, create);
    const unrelated = personalApprovalSecrets('opencrane-package-3', 'separate-id');
    await assert.rejects(unrelated.readPinned(read, active));
    const copy = join(root, 'no-receipt');
    await assert.rejects(pair.install(copy, read, create));
    assert(await pair.readPinned(read, active));
    const invalid = { personalApprovalRevision: 'not-a-revision' };
    await assert.rejects(pair.readPinned(read, invalid));
    const other = { personalApprovalFingerprint: '0'.repeat(64) };
    await assert.rejects(pair.upgrade(root, read, create, other));
    const client = fixture.secrets.get(approvalGateway);
    const listener = fixture.secrets.get(approvalListener);
    assert(client && listener);
    fixture.secrets.set(approvalGateway, { ...client, data: listener.data });
    await assert.rejects(pair.readPinned(read, active));
    fixture.secrets.set(approvalGateway, client);
    fixture.secrets.delete(approvalListener);
    await assert.rejects(pair.upgrade(root, read, create, active));
    assert.deepEqual(fixture.created, [approvalGateway, approvalListener]);
  }
  finally
  {
    await rm(root, cleanup);
  }
}

test('refuses foreign, missing, swapped or unrecognised approval credentials', refusedApproval);


/** A replaced Kubernetes namespace must never resume the old installation's pending pair. */
async function packageReinstalled()
{
  const root = await mkdtemp(join(tmpdir(), 'new-approval-'));
  try
  {
    const initial = cluster(root);
    const oldRoles = personalApprovalSecrets(namespace, instance);
    const first = await oldRoles.install(root, initial.read, initial.create);
    const replacement = cluster(root);
    const newRoles = personalApprovalSecrets(namespace, 'replacement-namespace-id');
    const second = await newRoles.install(root, replacement.read, replacement.create);
    assert.notEqual(first.personalApprovalFingerprint, second.personalApprovalFingerprint);
    await assert.rejects(newRoles.readPinned(replacement.read, first));
  }
  finally
  {
    await rm(root, cleanup);
  }
}

test('issue independent approval roles after a package slot is reused', packageReinstalled);
