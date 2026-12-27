/** @file Start the personal Approver alone with a real event log, permissions and TLS roles. */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect as openTcp, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { connect } from 'node:tls';
import { it, onTestFinished, vi } from 'vitest';

import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { openfga, until } from '@opencrane/authz-fixture';
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import { freePort } from '@opencrane/nats-network-fixture/ports';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import {
  ApprovalChannel, ApprovalIdentity, approvalReceipt, approvalReview,
} from '@opencrane/tools-credentials-approval/channel';

import { ensureApprovalCredentials } from '../../../infra/dev-stack/key-check-certificates.ts';
import { gatewayApproval } from '../../../infra/dev-stack/private-approval.ts';
import { packagedSettings } from '../../../infra/dev-stack/test/approval-exchange.ts';
import { localService } from '../../../infra/dev-stack/test/service-name.ts';
import { personalSettings } from '../src/personal/settings.ts';
import { saveAccountReview } from './personal-key-history.ts';

const terminate = 'SIGTERM';
const localAddress = '127.0.0.1';
const namespace = 'isolated-approver';
const serviceName = 'approver.isolated-approver.svc';
const entry = join(import.meta.dirname, '../src/personal-main.ts');
const listening = 'Personal approval listening';
const testDeadlineMs = 90_000;
const silo = 'one';
const projection = 'projection';
const member = 'member';
const resource = 'mcp_server';

/** Applying member and grant receipts to OpenFGA should not query a database. */
function unexpectedQuery(): never
{
  throw new Error('Personal approval cannot use a SQL connection');
}

/** Prepare a published identity tool, one real member and the matching permission receipts. */
async function installation(packaged = true)
{
  const log = await natsFixture();
  onTestFinished(log.close);
  const permissions = await openfga();
  const closePermissions = permissions.close.bind(permissions);
  onTestFinished(closePermissions);
  const binding = await createStore(permissions.apiUrl, silo);
  const access = memberAuthorisation(binding);
  const data = { memberId: 'alice', role: member, displayName: 'Alice', email: 'alice@example.test' };
  const joined = envelope(silo, 'member-alice', 'member.joined', data);
  await log.seed([joined]);
  const noDatabase = { query: unexpectedQuery };
  await access.handler.handle(joined, noDatabase);
  const saved = await saveAccountReview(log.store, binding);
  const stream = grantStream(resource, saved.reference.serverId);
  const [grant] = await history(log.store, stream, silo);
  assert(grant);
  await access.handler.handle(grant.event, noDatabase);

  const root = join(tmpdir(), 'personal-approver-');
  const directory = await mkdtemp(root);

  /** Remove both roles after all child processes and test clients have stopped. */
  async function removeCredentials()
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }

  onTestFinished(removeCredentials);
  const scope = packaged ? namespace : undefined;
  const roles = await ensureApprovalCredentials(directory, scope);
  const path = join(directory, 'personal-key-approval');
  const port = await freePort();
  const env = {
    ...log.env(projection),
    SILO_ID: silo,
    OPENFGA_API_URL: binding.apiUrl,
    OPENFGA_STORE_ID: binding.storeId,
    OPENFGA_MODEL_ID: binding.authorizationModelId,
    PERSONAL_APPROVAL_PORT: String(port),
    PERSONAL_APPROVAL_POD_IP: packaged ? localAddress : undefined,
    PERSONAL_APPROVAL_NAMESPACE: scope,
    PERSONAL_APPROVAL_CA_FILE: join(path, 'ca.crt'),
    PERSONAL_APPROVAL_CERT_FILE: join(path, 'approver.crt'),
    PERSONAL_APPROVAL_KEY_FILE: join(path, 'approver.key'),
  };
  const gateway = packagedSettings(directory, port, scope);
  return { binding, env, gateway, log, permissions, roles, port, saved };
}

type Installation = Awaited<ReturnType<typeof installation>>;

/** Run the exact service entry with no inherited gateway, writer or provider settings. */
function launch(env: NodeJS.ProcessEnv)
{
  const options = { env };
  const child = spawn(process.execPath, ['--experimental-strip-types', entry], options);
  let output = '';
  const result = Promise.withResolvers<number | null>();

  /** Collect readiness and startup failures without parsing request data. */
  function capture(bytes: Buffer)
  {
    output += bytes.toString();
  }

  /** Wait for the process to release its listener and both output streams. */
  function finished(code: number | null)
  {
    result.resolve(code);
  }

  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.on('error', result.reject);
  child.on('close', finished);

  /** Release the process even if a check fails midway through a TLS exchange. */
  async function clean()
  {
    if (child.exitCode === null && child.signalCode === null)
      child.kill('SIGKILL');
    await result.promise;
  }
  onTestFinished(clean);

  /** Report a crash immediately instead of waiting for a handshake on a closed port. */
  function started()
  {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error(output);
    return output.includes(listening);
  }

  /** Stop in the same way as Kubernetes during a rollout. */
  async function stop(signal: NodeJS.Signals = terminate)
  {
    child.kill(signal);
    assert.equal(await result.promise, 0, output);
  }

  /** Require refusal before readiness and keep installation credentials out of logs. */
  async function refused()
  {
    assert.equal(await result.promise, 1, output);
    assert.equal(output.includes(listening), false);
    assert.equal(output.includes('PRIVATE KEY'), false);
  }

  return { started, stop, refused };
}

/** Open an authenticated reference check without sharing any state with the child process. */
async function review(fixture: Installation)
{
  const endpoint = { ...fixture.roles.gateway, host: localAddress, port: fixture.port };
  const options = fixture.env.PERSONAL_APPROVAL_NAMESPACE
    ? { ...endpoint, servername: serviceName }
    : endpoint;
  const socket = connect(options);
  await once(socket, 'secureConnect');
  const channel = new ApprovalChannel(socket, ApprovalIdentity.Approver);
  onTestFinished(channel.close);
  const nonce = randomUUID();
  const { memberId, serverId, connectionId, sequence } = fixture.saved.reference;
  channel.send([nonce, silo, memberId, serverId, connectionId, sequence]);
  const reply = await channel.read();
  const [requestId, challenge] = approvalReview.parse(reply);
  assert.equal(requestId, nonce);

  /** Complete the review only over the same authenticated socket. */
  async function confirm()
  {
    channel.send([challenge]);
    const confirmation = await channel.read();
    const receipt = approvalReceipt.parse(confirmation);
    assert.deepEqual(receipt, [nonce, challenge]);
    channel.accepted();
  }
  return { confirm, signal: channel.signal };
}

/** Ignore event arguments when checking for a clean end to an unfinished handshake. */
async function waitForClose(handshake: Socket): Promise<void>
{
  await once(handshake, 'close');
}

/** Require the packaged client and the independent process to agree on the same saved review. */
async function checkReplacement(fixture: Installation)
{
  const queries = localService();
  try {
    const flags = ['--report-gateway-exit'];
    const { binding, gateway, log, saved } = fixture;
    const request = await gatewayApproval(gateway, flags, log.store, binding);
    const permit = await request(saved.reference);
    await permit.confirm();
    assert.deepEqual(queries, [serviceName]);
  } finally {
    vi.restoreAllMocks();
  }
}

/** Stop pending reviews and unfinished handshakes without holding a budget lease. */
async function independentLifecycle()
{
  const fixture = await installation();
  const before = await fixture.log.store.head();
  const listener = launch(fixture.env);
  await until(listener.started);
  const approved = await review(fixture);
  await approved.confirm();
  const pending = await review(fixture);
  const handshake = openTcp(fixture.port, localAddress);
  await once(handshake, 'connect');
  const closed = waitForClose(handshake);
  await listener.stop();
  await closed;
  assert.equal(pending.signal.aborted, true);
  await assert.rejects(pending.confirm());
  const replacement = launch(fixture.env);
  await until(replacement.started);
  const current = await review(fixture);
  await current.confirm();
  await checkReplacement(fixture);
  await replacement.stop();
  assert.equal(await fixture.log.store.head(), before);
}

it('approves with read-only services and discards pending work when replaced',
  independentLifecycle, testDeadlineMs);

/** Reject incomplete, ambiguous or privileged settings without consulting a live service. */
function restrictConfiguration()
{
  const env = {
    PERSONAL_APPROVAL_CA_FILE: '/run/approval/ca.crt',
    PERSONAL_APPROVAL_CERT_FILE: '/run/approval/approver.crt',
    PERSONAL_APPROVAL_KEY_FILE: '/run/approval/approver.key',
    PERSONAL_APPROVAL_PORT: '1',
    SILO_ID: 'one',
    OPENFGA_API_URL: 'http://openfga:8080',
    OPENFGA_STORE_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    OPENFGA_MODEL_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAW',
    NATS_URL: 'tls://nats:4222',
    NATS_CA_FILE: '/run/files/ca.crt',
    NATS_CERT_FILE: '/run/files/projection.crt',
    NATS_KEY_FILE: '/run/files/projection.key',
    NATS_NKEY_SEED_FILE: '/run/files/projection.seed',
    NATS_INBOX_PREFIX: '_INBOX.projection',
  };
  const local = personalSettings(env);
  assert.equal(local.port, 1);
  assert.equal(local.target, undefined);
  const pod = { PERSONAL_APPROVAL_POD_IP: 'fd00::2', PERSONAL_APPROVAL_NAMESPACE: namespace };
  const supplied = { ...env, ...pod, PERSONAL_APPROVAL_PORT: '65535' };
  const packaged = personalSettings(supplied);
  assert.equal(packaged.port, 65535);
  assert.equal(packaged.target?.address, 'fd00::2');
  assert.equal(packaged.target?.service, 'approver.isolated-approver.svc');

  const invalid: NodeJS.ProcessEnv[] = [
    { PERSONAL_APPROVAL_PORT: '0' },
    { PERSONAL_APPROVAL_PORT: '65536' },
    { PERSONAL_APPROVAL_PORT: ' 1' },
    { PERSONAL_APPROVAL_PORT: '+1' },
    { PERSONAL_APPROVAL_PORT: '1.2' },
    { PERSONAL_APPROVAL_PORT: 'NaN' },
    { PERSONAL_APPROVAL_CA_FILE: './ca.crt' },
    { PERSONAL_APPROVAL_KEY_FILE: '/run/other/../role.key' },
    { PERSONAL_APPROVAL_POD_IP: localAddress },
    { PERSONAL_APPROVAL_NAMESPACE: namespace },
    { ...pod, PERSONAL_APPROVAL_NAMESPACE: 'not.valid' },
    { ...pod, PERSONAL_APPROVAL_POD_IP: '0.0.0.0' },
    { ...pod, PERSONAL_APPROVAL_POD_IP: '0:0:0:0:0:0:0:0' },
    { ...pod, PERSONAL_APPROVAL_POD_IP: 'fe80::1%eth0' },
    { ...pod, PERSONAL_APPROVAL_POD_IP: 'localhost' },
    { OPENFGA_API_URL: 'https://member@permissions' },
    { OPENFGA_API_URL: 'http://permissions/admin' },
    { OPENFGA_API_URL: 'file:///tmp' },
    { OPENFGA_STORE_ID: 'unbound' },
    { OPENFGA_MODEL_ID: 'unbound' },
    { NATS_CA_FILE: '/run/other.crt' },
    { NATS_CERT_FILE: '/run/command.crt' },
    { NATS_KEY_FILE: '/run/command.key' },
    { NATS_NKEY_SEED_FILE: '/run/command.seed' },
    { NATS_INBOX_PREFIX: '_INBOX.command' },
  ];
  for (const name of Object.keys(env))
    invalid.push({ [name]: undefined });
  for (const change of invalid) {
    const configuration = { ...env, ...change };
    const parse = personalSettings.bind(undefined, configuration);
    const fields = Object.keys(change);
    assert.throws(parse, Error, fields.join(', '));
  }
}

it('requires a single local or Pod listener and the projection identity', restrictConfiguration);

/** Require the right role, installation and both read services before binding a port. */
async function refuseStartup()
{
  const fixture = await installation();
  const unused = await freePort();
  const env = fixture.env;
  const keys = dirname(env.PERSONAL_APPROVAL_CERT_FILE);
  const wrongRole = {
    ...env,
    PERSONAL_APPROVAL_CERT_FILE: join(keys, 'gateway.crt'),
    PERSONAL_APPROVAL_KEY_FILE: join(keys, 'gateway.key'),
  };
  const invalid = [
    wrongRole,
    { ...env, PERSONAL_APPROVAL_KEY_FILE: wrongRole.PERSONAL_APPROVAL_KEY_FILE },
    { ...env, PERSONAL_APPROVAL_NAMESPACE: 'other-silo' },
    { ...env, ...fixture.log.env('command') },
    { ...env, OPENFGA_API_URL: 'http://127.0.0.1:' + unused },
    { ...env, NATS_URL: '127.0.0.1:' + unused },
  ];
  for (const configuration of invalid) {
    const failed = launch(configuration);
    await failed.refused();
  }
}

it('stays closed on a wrong role, another namespace or an unavailable store',
  refuseStartup, testDeadlineMs);

/** Do not trust a successful initial review when permissions disappear during DNS. */
async function requireLiveAccess()
{
  const fixture = await installation(false);
  const listener = launch(fixture.env);
  await until(listener.started);
  const permit = await review(fixture);
  await fixture.permissions.pause();
  try {
    await assert.rejects(permit.confirm());
  } finally {
    await fixture.permissions.resume();
  }
  await listener.stop('SIGINT');
}

it('refuses a final check when the permissions service disappears on loopback',
  requireLiveAccess, testDeadlineMs);
