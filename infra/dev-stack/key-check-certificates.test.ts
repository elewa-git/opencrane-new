/** @file Keep personal keys and budget changes on separate authenticated connections. */
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdtemp, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { connect, createServer, type TLSSocket } from 'node:tls';

import { budgetCommandTls, settlementTls, usageTls } from '@opencrane/budgets-commands/transport';

import {
  ensureApprovalCredentials, ensureBudgetCommandCredentials, ensureKeyCheckCredentials,
  ensureSettlementCredentials, ensureUsageCredentials, temporaryWebsiteCredentials,
  verifyApprovalCredentials, websiteInstallation,
} from './key-check-certificates.ts';

type Credentials = Awaited<ReturnType<typeof ensureKeyCheckCredentials>>;
const directoryName = 'gateway-key-check';

/** Make the peers exchange a real authenticated reply using the provisioned files. */
async function handshake(
  identity: Credentials['gateway'], peer: Credentials['server'], subject: string,
  servername?: string,
)
{
  function welcome(socket: TLSSocket)
  {
    assert.equal(socket.authorized, true);
    assert.equal(socket.getPeerCertificate().subject.CN, subject);
    socket.end('verified');
  }

  const options = {
    ...identity, minVersion: 'TLSv1.3' as const, requestCert: true, rejectUnauthorized: true,
  };
  const listener = createServer(options, welcome);
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  assert(address && typeof address !== 'string');
  const clientOptions = { ...peer, ca: identity.ca, host: '127.0.0.1', port: address.port, servername };
  const client = connect(clientOptions);
  try
  {
    const reply = Promise.withResolvers<string>();
    function received(bytes: Buffer)
    {
      reply.resolve(bytes.toString());
    }
    function closed()
    {
      reply.reject(new Error('No authenticated reply'));
    }
    client.once('data', received);
    client.once('error', reply.reject);
    client.once('close', closed);
    assert.equal(await reply.promise, 'verified');
  }
  finally
  {
    client.destroy();
    const stopped = Promise.withResolvers<void>();
    listener.once('close', stopped.resolve);
    listener.close();
    await stopped.promise;
  }
}

async function checksRoleCredentials()
{
  const root = await mkdtemp(join(tmpdir(), 'key-check-roles-'));
  try
  {
    const keys = await ensureKeyCheckCredentials(root);
    const retry = await ensureKeyCheckCredentials(root);
    assert(isDeepStrictEqual(retry, keys));
    const client = new X509Certificate(keys.server.cert);
    const gateway = new X509Certificate(keys.gateway.cert);
    assert.equal(client.subject, 'CN=opencrane-server');
    assert.equal(gateway.subject, 'CN=opencrane-agent-gateway');
    assert.deepEqual(client.keyUsage, ['1.3.6.1.5.5.7.3.2']);
    assert.deepEqual(gateway.keyUsage, ['1.3.6.1.5.5.7.3.1']);
    assert.equal(gateway.checkIP('127.0.0.1'), '127.0.0.1');
    assert.equal(gateway.checkHost('agent-gateway'), 'agent-gateway');
    assert.equal(gateway.checkHost('unrelated'), undefined);
    const path = join(root, directoryName);
    const files = await readdir(path);
    files.sort();
    const expected = ['ca.crt', 'gateway.crt', 'gateway.key', 'server.crt', 'server.key'];
    assert.deepEqual(files, expected);
    for (const file of files)
    {
      const details = await stat(join(path, file));
      assert.equal(details.mode & 0o777, 0o600);
    }
    await handshake(keys.gateway, keys.server, 'opencrane-server');
    await assert.rejects(handshake(keys.gateway, keys.gateway, 'opencrane-server'));
    const other = await ensureKeyCheckCredentials(path);
    await assert.rejects(handshake(keys.gateway, other.server, 'opencrane-server'));
  }
  finally
  {
    await rm(root, { recursive: true, force: true });
  }
}

test('keeps a role-specific client and server across independent restarts', checksRoleCredentials);

async function rejectsInvalidFiles()
{
  const root = await mkdtemp(join(tmpdir(), 'key-check-invalid-'));
  const path = join(root, directoryName);
  try
  {
    await ensureKeyCheckCredentials(root);
    const server = join(path, 'server.key');
    const gateway = join(path, 'gateway.key');
    const original = await ensureKeyCheckCredentials(root);
    await copyFile(gateway, server);
    await assert.rejects(ensureKeyCheckCredentials(root));
    await writeFile(server, original.server.key);
    await rm(gateway);
    await assert.rejects(ensureKeyCheckCredentials(root));
    const foreign = join(root, 'other-key');
    await writeFile(foreign, original.gateway.key);
    await symlink(foreign, gateway);
    await assert.rejects(ensureKeyCheckCredentials(root));
  }
  finally
  {
    await rm(root, { recursive: true, force: true });
  }
}

test('refuses replaced, missing or linked leaf files without reissuing', rejectsInvalidFiles);


/** Keep the Gateway's client keys distinct from both roles on the candidate handoff. */
async function checkApprovalRoles()
{
  const prefix = join(tmpdir(), 'approval-roles-');
  const root = await mkdtemp(prefix);
  try
  {
    const submission = await ensureKeyCheckCredentials(root);
    const roles = await ensureApprovalCredentials(root);
    const repeated = await ensureApprovalCredentials(root);
    assert(isDeepStrictEqual(repeated, roles));
    assert.equal(roles.gateway.ca.equals(submission.gateway.ca), false);
    assert.equal(roles.gateway.key.equals(submission.gateway.key), false);
    assert.equal(roles.gateway.key.equals(roles.approver.key), false);
    const authority = new X509Certificate(roles.gateway.ca);
    const gateway = new X509Certificate(roles.gateway.cert);
    const approver = new X509Certificate(roles.approver.cert);
    assert.equal(authority.subject, 'CN=opencrane-personal-approval');
    assert.equal(gateway.subject, 'CN=opencrane-agent-gateway');
    assert.equal(approver.subject, 'CN=opencrane-approver');
    assert.equal(approver.checkIP('127.0.0.1'), '127.0.0.1');
    assert.equal(approver.checkHost('approver'), 'approver');
    assert.equal(approver.checkHost('agent-gateway'), undefined);
    assert.deepEqual(gateway.keyUsage, ['1.3.6.1.5.5.7.3.2']);
    assert.deepEqual(approver.keyUsage, ['1.3.6.1.5.5.7.3.1']);
    const path = join(root, 'personal-key-approval');
    const files = await readdir(path);
    files.sort();
    const expected = ['approver.crt', 'approver.key', 'ca.crt', 'gateway.crt', 'gateway.key'];
    assert.deepEqual(files, expected);

    const subject = 'opencrane-agent-gateway';
    await handshake(roles.approver, roles.gateway, subject);
    await assert.rejects(handshake(roles.approver, roles.approver, subject));
    await assert.rejects(handshake(roles.approver, submission.server, subject));
    await assert.rejects(handshake(roles.approver, submission.gateway, subject));
    await assert.rejects(handshake(submission.gateway, roles.gateway, 'opencrane-server'));
    const other = await ensureApprovalCredentials(path);
    await assert.rejects(handshake(roles.approver, other.gateway, subject));

    const previous = join(root, 'gateway-key-check', 'gateway.key');
    await copyFile(previous, join(path, 'gateway.key'));
    await assert.rejects(ensureApprovalCredentials(root));
    const intact = await ensureKeyCheckCredentials(root);
    assert(isDeepStrictEqual(intact, submission));
  }
  finally
  {
    const options = { recursive: true, force: true };
    await rm(root, options);
  }
}

test('isolates Gateway approval from candidate submission and other silos', checkApprovalRoles);

/** The packaged listener must have the one DNS name derived from its namespace. */
async function packagedRole()
{
  const directory = await mkdtemp(join(tmpdir(), 'packaged-approval-'));
  try
  {
    const current = 'opencrane-package-2';
    const other = 'opencrane-package-3';
    const service = 'approver.opencrane-package-2.svc';
    const wrongService = 'approver.opencrane-package-3.svc';
    const roles = await ensureApprovalCredentials(directory, current);
    const subject = 'opencrane-agent-gateway';
    const listener = new X509Certificate(roles.approver.cert);
    assert.equal(listener.subjectAltName, 'DNS:approver.opencrane-package-2.svc');
    const expiresAt = verifyApprovalCredentials(current, roles.gateway, roles.approver);
    assert(expiresAt > Date.now());
    assert.throws(verifyApprovalCredentials.bind(null, other, roles.gateway, roles.approver));
    assert.throws(verifyApprovalCredentials.bind(null, current, roles.approver, roles.gateway));
    await handshake(roles.approver, roles.gateway, subject, service);
    await assert.rejects(handshake(roles.approver, roles.gateway, subject, wrongService));
    await assert.rejects(handshake(roles.approver, roles.gateway, subject));
    await assert.rejects(ensureApprovalCredentials(directory, other));
    const invalid = ['', 'two.svc', 'other,DNS:spoofed', 'three\nsubjectAltName=DNS:spoofed'];
    for (const namespace of invalid)
      await assert.rejects(ensureApprovalCredentials(directory, namespace));
  }
  finally
  {
    const cleanup = { recursive: true, force: true };
    await rm(directory, cleanup);
  }
}

test('binds a packaged approval pair to its exact service and namespace', packagedRole);

/** Keep the Gateway role for spending changes separate from either personal key exchange. */
async function budgetRoles()
{
  const directory = await mkdtemp(join(tmpdir(), 'budget-roles-'));
  try
  {
    const roles = await ensureBudgetCommandCredentials(directory);
    const approval = await ensureApprovalCredentials(directory);
    const submission = await ensureKeyCheckCredentials(directory);
    const issuer = new X509Certificate(roles.gateway.ca);
    const client = 'CN=opencrane-budget-gateway';
    const listener = 'CN=opencrane-budget-writer';
    assert.equal(issuer.subject, 'CN=opencrane-budget-command');
    budgetCommandTls(roles.gateway, client);
    budgetCommandTls(roles.writer, listener);
    await handshake(roles.writer, roles.gateway, 'opencrane-budget-gateway');
    const wrongKey = { ...roles.gateway, key: roles.writer.key };
    const anotherRoot = Buffer.concat([roles.gateway.ca, approval.gateway.ca]);
    const extraAuthority = { ...roles.gateway, ca: anotherRoot };
    const invalid = [roles.writer, wrongKey, extraAuthority, approval.gateway, submission.server];
    for (const identity of invalid)
      assert.throws(budgetCommandTls.bind(null, identity, client));
    assert.throws(budgetCommandTls.bind(null, roles.gateway, listener));
    await assert.rejects(handshake(roles.writer, approval.gateway, 'opencrane-budget-gateway'));
    await assert.rejects(handshake(roles.writer, submission.server, 'opencrane-budget-gateway'));
    assert.deepEqual(await ensureBudgetCommandCredentials(directory), roles);
  }
  finally
  {
    const cleanup = { recursive: true, force: true };
    await rm(directory, cleanup);
  }
}

test('accepts only the dedicated Gateway and writer pair for signed budget changes', budgetRoles);

/** Keep the writer's DNS certificate within one installation, with no loopback alternative. */
async function namedBudgetRoles()
{
  const directory = await mkdtemp(join(tmpdir(), 'budget-namespace-'));
  try
  {
    const namespace = 'budget-test';
    const another = 'other-install';
    const service = 'budget.budget-test.svc';
    const wrong = 'budget.other-install.svc';
    const gateway = 'opencrane-budget-gateway';
    const writer = 'CN=opencrane-budget-writer';
    const pair = await ensureBudgetCommandCredentials(directory, namespace);
    const certificate = new X509Certificate(pair.writer.cert);
    assert.equal(certificate.subjectAltName, 'DNS:budget.budget-test.svc');
    budgetCommandTls(pair.writer, writer, namespace);
    assert.throws(budgetCommandTls.bind(null, pair.writer, writer, another));
    assert.throws(budgetCommandTls.bind(null, pair.writer, writer));
    await handshake(pair.writer, pair.gateway, gateway, service);
    await assert.rejects(handshake(pair.writer, pair.gateway, gateway, wrong));
    await assert.rejects(handshake(pair.writer, pair.gateway, gateway));
    await assert.rejects(ensureBudgetCommandCredentials(directory, another));
    await assert.rejects(ensureBudgetCommandCredentials(directory));
    const invalid = ['', 'two.svc', 'budget.other.svc', 'other,DNS:test', 'https://other'];
    for (const label of invalid)
      await assert.rejects(ensureBudgetCommandCredentials(directory, label));
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}

test('checks the exact private budget service name with no IP fallback', namedBudgetRoles);


/** Check both halves of the settlement connection against the spending and recovery roles. */
async function settlementRoles()
{
  const directory = await mkdtemp(join(tmpdir(), 'budget-settlement-'));
  try
  {
    const command = await ensureBudgetCommandCredentials(directory);
    const pair = await ensureSettlementCredentials(directory);
    const issuer = new X509Certificate(pair.writer.ca);
    assert.equal(issuer.subject, 'CN=opencrane-budget-settlement');
    const dispatcher = 'CN=opencrane-budget-dispatcher';
    const listener = 'CN=opencrane-budget-settlement-writer';
    settlementTls(pair.dispatcher, dispatcher);
    settlementTls(pair.writer, listener);
    const client = 'opencrane-budget-dispatcher';
    await handshake(pair.writer, pair.dispatcher, client);
    await assert.rejects(handshake(pair.writer, command.gateway, client));
    await assert.rejects(handshake(command.writer, pair.dispatcher, 'opencrane-budget-gateway'));
    for (const role of [command.writer, command.gateway])
    {
      assert.throws(settlementTls.bind(null, role, listener));
      assert.throws(settlementTls.bind(null, role, dispatcher));
    }
    for (const role of [pair.dispatcher, pair.writer])
    {
      assert.throws(budgetCommandTls.bind(null, role, 'CN=opencrane-budget-gateway'));
      assert.throws(budgetCommandTls.bind(null, role, 'CN=opencrane-budget-writer'));
    }
    assert.throws(settlementTls.bind(null, pair.writer, dispatcher));
    assert.throws(settlementTls.bind(null, pair.dispatcher, listener));
    const wrongKey = { ...pair.dispatcher, key: command.gateway.key };
    assert.throws(settlementTls.bind(null, wrongKey, dispatcher));
    assert.deepEqual(await ensureSettlementCredentials(directory), pair);
    await assert.rejects(ensureSettlementCredentials(directory, 'production'));
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}

test('keeps settlement credentials separate from both spending roles', settlementRoles);

/** Require the single Budget Service name for the disposable settlement listener. */
async function namedSettlement()
{
  const directory = await mkdtemp(join(tmpdir(), 'named-settlement-'));
  try
  {
    const namespace = 'budget-test';
    const service = 'budget.budget-test.svc';
    const wrong = 'budget.other-install.svc';
    const dispatcher = 'opencrane-budget-dispatcher';
    const writer = 'CN=opencrane-budget-settlement-writer';
    const pair = await ensureSettlementCredentials(directory, namespace);
    const certificate = new X509Certificate(pair.writer.cert);
    assert.equal(certificate.subjectAltName, 'DNS:budget.budget-test.svc');
    settlementTls(pair.writer, writer, namespace);
    assert.throws(settlementTls.bind(null, pair.writer, writer, 'other-install'));
    assert.throws(settlementTls.bind(null, pair.writer, writer));
    await handshake(pair.writer, pair.dispatcher, dispatcher, service);
    await assert.rejects(handshake(pair.writer, pair.dispatcher, dispatcher, wrong));
    await assert.rejects(handshake(pair.writer, pair.dispatcher, dispatcher));
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}

test('checks the settlement writer name against just one service', namedSettlement);

/** Require an independent issuer and role on both ends of each Budget exchange. */
async function usageRoles()
{
  const directory = await mkdtemp(join(tmpdir(), 'budget-usage-'));
  try
  {
    const pair = await ensureUsageCredentials(directory);
    const command = await ensureBudgetCommandCredentials(directory);
    const settlement = await ensureSettlementCredentials(directory);
    const issuer = new X509Certificate(pair.gateway.ca);
    assert.equal(issuer.subject, 'CN=opencrane-budget-usage');
    const client = 'CN=opencrane-budget-usage-gateway';
    const writer = 'CN=opencrane-budget-usage-writer';
    const subject = 'opencrane-budget-usage-gateway';
    usageTls(pair.gateway, client);
    usageTls(pair.writer, writer);
    await handshake(pair.writer, pair.gateway, subject);
    await assert.rejects(handshake(pair.writer, command.gateway, subject));
    await assert.rejects(handshake(pair.writer, settlement.dispatcher, subject));
    await assert.rejects(handshake(command.writer, pair.gateway, 'opencrane-budget-gateway'));
    await assert.rejects(handshake(settlement.writer, pair.gateway, 'opencrane-budget-dispatcher'));
    for (const role of [command.gateway, command.writer, settlement.dispatcher, settlement.writer])
    {
      assert.throws(usageTls.bind(null, role, writer));
      assert.throws(usageTls.bind(null, role, client));
    }
    for (const role of [pair.gateway, pair.writer])
    {
      assert.throws(budgetCommandTls.bind(null, role, 'CN=opencrane-budget-gateway'));
      assert.throws(budgetCommandTls.bind(null, role, 'CN=opencrane-budget-writer'));
      assert.throws(settlementTls.bind(null, role, 'CN=opencrane-budget-dispatcher'));
      assert.throws(settlementTls.bind(null, role, 'CN=opencrane-budget-settlement-writer'));
    }
    assert.throws(usageTls.bind(null, pair.gateway, writer));
    assert.throws(usageTls.bind(null, pair.writer, client));
    assert.deepEqual(await ensureUsageCredentials(directory), pair);
    await assert.rejects(ensureUsageCredentials(directory, 'test-install'));
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}

test('refuses every cross-use of usage, spending and settlement identities', usageRoles);

/** Refuse both a disposable pair and a real pair left behind by an earlier namespace. */
async function distinctWebsiteIssuers()
{
  const namespace = 'opencrane-website';
  const first = 'first-namespace';
  const second = 'second-namespace';
  const invalidHost = 'other.namespace';
  const blank = ' ';
  function foreignHost()
  {
    return websiteInstallation(invalidHost, first);
  }
  function missingUid()
  {
    return websiteInstallation(namespace, blank);
  }
  assert.throws(foreignHost);
  assert.throws(missingUid);
  const root = await mkdtemp(join(tmpdir(), 'website-certificate-'));
  try
  {
    const installation = websiteInstallation(namespace, first);
    const replacement = websiteInstallation(namespace, second);
    const disposable = await temporaryWebsiteCredentials(namespace);
    const original = await installation.issue(root);
    assert(installation.verify(original) > Date.now());
    function fixtureIssuer()
    {
      return installation.verify(disposable);
    }
    function staleOriginal()
    {
      return replacement.verify(original);
    }
    assert.throws(fixtureIssuer);
    assert.throws(staleOriginal);
    await assert.rejects(replacement.issue(root));
  }
  finally
  {
    await rm(root, { force: true, recursive: true });
  }
}

test('website issuers must belong to this installation', distinctWebsiteIssuers);
