/** @file Refuse foreign roles and unrelated operations before checking an administrator's rights. */
import { rejects } from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { chmod, link, rm, symlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { join } from 'node:path';

import { afterEach, assert, it, onTestFinished, vi } from 'vitest';

import {
  configuredWebsiteClient, configuredWebsiteListener,
} from '@opencrane/computers-website-permissions/configuration';
import { WebsiteRole, WebsiteService } from '@opencrane/computers-website-permissions/roles';
import { mountedWebsiteIdentity } from '@opencrane/computers-website-permissions/settings';
import { websiteClient } from '@opencrane/computers-website-permissions/transport';
import type {
  WebsiteCredentials,
} from '@opencrane/computers-website-permissions/transport.types';
import type {
  WebsitePermissionRequest,
} from '@opencrane/protocol-computers-destinations/approval.types';

import {
  alternativeWebsiteLeaves, temporaryWebsiteCredentials,
} from '../../../infra/dev-stack/key-check-certificates.ts';
import { localService } from '../../../infra/dev-stack/test/service-name.ts';
import {
  websiteChannels, websiteEndpoint,
} from '../../../infra/dev-stack/test/website-permission.ts';
import { websiteRoleVolume } from '../../../infra/dev-stack/test/website-role-volume.ts';

afterEach(vi.restoreAllMocks);

const operationName = 'egress.domains_set';
const installation = 'example';
const change = {
  silo: installation,
  memberId: 'alice',
  nonce: '42b59aba-23ad-487b-93fc-ddf7b54e7fb7',
  changeDigest: '3'.repeat(64),
  operation: operationName,
};
const websitePath = '/permissions/websites';
const keyPath = '/personal-keys/verify';
const secureVersion = 'TLSv1.3';
const fixtureDeadlineMs = 30_000;

/** A refused request proves the callback ran. A connection failure must never reach it. */
function observedRefusal()
{
  const received: WebsitePermissionRequest[] = [];

  function observe(input: WebsitePermissionRequest)
  {
    received.push(input);
    const answer = { request: input, allowed: false } as const;
    return Promise.resolve(answer);
  }

  return { received, observe };
}

/** Even when the client trusts the listener, the listener must verify its client independently. */
async function requireBothRoles()
{
  const { submission, approval } = await temporaryWebsiteCredentials();
  const other = await temporaryWebsiteCredentials();
  const { received, observe } = observedRefusal();
  const signal = new AbortController().signal;

  const server = { local: submission.listener, peer: submission.client.cert };
  const target = { service: WebsiteService.Gateway };
  const gateway = await websiteEndpoint(server, observe, target);
  const admin = { local: submission.client, peer: submission.listener.cert };
  const wrongRole = { ...approval.client, ca: submission.client.ca };
  const foreign = { ...other.submission.client, ca: submission.client.ca };
  for (const local of [wrongRole, foreign])
  {
    const wrongCaller = { ...admin, local };
    const send = websiteClient.bind(null, gateway.url, wrongCaller, target);
    assert.throws(send);
    const reference = JSON.stringify(change);
    await rejects(post(gateway.url, local, websitePath, reference));
  }

  const wrongPin = { ...admin, peer: approval.listener.cert };
  const wrongListener = websiteClient.bind(null, gateway.url, wrongPin, target);
  assert.throws(wrongListener);

  const wrongClient = { ...server, peer: approval.client.cert };
  await rejects(websiteEndpoint(wrongClient, observe, target));
  assert.isEmpty(received);

  const check = websiteClient(gateway.url, admin, target);
  const denied = await check(change, signal);
  assert.isFalse(denied.allowed);
  assert.deepEqual(received, [change]);
}

it('rejects other roles, installations and peer certificates before checking membership',
  requireBothRoles, fixtureDeadlineMs);

/** Exercise the receiver even when a sender ignores the website client contract. */
async function post(origin: string, identity: WebsiteCredentials, path: string, body: string)
{
  const url = new URL(path, origin);
  const headers = { 'content-length': Buffer.byteLength(body), 'content-type': 'application/json' };
  const options = {
    ...identity, minVersion: secureVersion, rejectUnauthorized: true,
    method: 'POST', agent: false, headers,
  } as const;
  const reply = Promise.withResolvers<IncomingMessage>();
  const outgoing = request(url, options, reply.resolve);
  outgoing.once('error', reply.reject);
  outgoing.end(body);
  const response = await reply.promise;
  response.destroy();
  return response.statusCode;
}

/** Neither website port offers a personal key operation, even to its own authenticated caller. */
async function rejectKeyChecks()
{
  const { submission, approval } = await temporaryWebsiteCredentials();
  const { received, observe } = observedRefusal();

  const reference = JSON.stringify(change);
  const otherOperation = { ...change, operation: keyPath };
  const otherBody = JSON.stringify(otherOperation);
  const unexpected = { ...change, connectionId: 'test' };
  const unexpectedBody = JSON.stringify(unexpected);
  const gateway = { ...submission, service: WebsiteService.Gateway };
  const approver = { ...approval, service: WebsiteService.Approver };
  for (const { client, listener, service } of [gateway, approver])
  {
    const identity = { local: listener, peer: client.cert };
    const target = { service };
    const server = await websiteEndpoint(identity, observe, target);
    assert.equal(await post(server.url, client, keyPath, reference), 404);
    assert.equal(await post(server.url, client, websitePath, otherBody), 503);
    assert.equal(await post(server.url, client, websitePath, unexpectedBody), 503);
  }
  assert.isEmpty(received);
}

it('serves no personal key checks on either authenticated website port',
  rejectKeyChecks, fixtureDeadlineMs);

/** Use the right credentials but send a foreign silo or return another attempt's answer. */
async function enforceBinding()
{
  const received: WebsitePermissionRequest[] = [];
  const otherNonce = 'a6f2d800-efde-4506-85a2-7cfad55d02ab';
  const member: [string, number] = ['member-alice', 1];
  const owner: [string, number] = ['ownership-example', 1];

  function swap(input: WebsitePermissionRequest)
  {
    received.push(input);
    const another = { ...input, nonce: otherNonce };
    const positions = [member, owner];
    const answer = { request: another, allowed: true as const, positions };
    return Promise.resolve(answer);
  }

  const services = await websiteChannels(installation, swap);
  const signal = new AbortController().signal;
  const otherSilo = { ...change, silo: 'other' };
  await rejects(services.check(otherSilo, signal));
  assert.isEmpty(received);
  await rejects(services.check(change, signal));
  assert.deepEqual(received, [change]);
}

it('rejects a foreign silo and a substituted reply over the two authenticated connections',
  enforceBinding, fixtureDeadlineMs);

/** Use the public service role names under two disposable issuers that no installation trusts. */
async function distinctRoles()
{
  const { submission, approval } = await temporaryWebsiteCredentials();
  const submitIssuer = new X509Certificate(submission.client.ca);
  const approveIssuer = new X509Certificate(approval.client.ca);
  assert.equal(submitIssuer.subject, 'CN=opencrane-test-website-request');
  assert.equal(approveIssuer.subject, 'CN=opencrane-test-website-approval');
  assert.isFalse(submitIssuer.publicKey.equals(approveIssuer.publicKey));
  const admin = new X509Certificate(submission.client.cert);
  const gateway = new X509Certificate(submission.listener.cert);
  const reviewer = new X509Certificate(approval.client.cert);
  const approver = new X509Certificate(approval.listener.cert);
  assert.equal(admin.subject, 'CN=opencrane-admin-api');
  assert.equal(gateway.subject, 'CN=opencrane-website-gateway');
  assert.equal(reviewer.subject, 'CN=opencrane-website-reviewer');
  assert.equal(approver.subject, 'CN=opencrane-website-approver');
  assert.isFalse(reviewer.publicKey.equals(gateway.publicKey));
}

it('issues four separate website roles under two test authorities', distinctRoles, fixtureDeadlineMs);

/** Refuse an identity for the wrong service or a mixed key set before opening a connection. */
async function localIdentityChecks()
{
  const { submission, approval } = await temporaryWebsiteCredentials();
  const other = await temporaryWebsiteCredentials();
  const gateway = { service: WebsiteService.Gateway };
  const approver = { service: WebsiteService.Approver };
  const address = 'https://127.0.0.1:44301';
  const admin = { local: submission.client, peer: submission.listener.cert };
  const wrongService = websiteClient.bind(null, address, admin, approver);
  assert.throws(wrongService);

  const reversed = { local: submission.listener, peer: submission.client.cert };
  const keyMismatch = { ...submission.client, key: approval.client.key };
  const wrongIssuer = { ...submission.client, ca: other.submission.client.ca };
  const bundle = [submission.client.ca, other.submission.client.ca];
  const mixedIssuers = { ...submission.client, ca: Buffer.concat(bundle) };
  const invalid = [
    reversed, { ...admin, local: keyMismatch }, { ...admin, local: wrongIssuer },
    { ...admin, local: mixedIssuers }, { ...admin, peer: other.submission.listener.cert },
  ];
  for (const identity of invalid)
  {
    const start = websiteClient.bind(null, address, identity, gateway);
    assert.throws(start);
  }
}

it('rejects credentials for a different service or authority before opening a socket',
  localIdentityChecks, fixtureDeadlineMs);

const testNamespace = 'admin-7';
const gatewayName = 'agent-gateway.admin-7.svc';
const approverName = 'approver.admin-7.svc';

/** Resolve both Service names to test listeners without disabling the real TLS host checks. */
async function verifyPrivateNames()
{
  const { received, observe } = observedRefusal();
  const peers = await websiteChannels(installation, observe, testNamespace);
  const queries = localService();
  const signal = new AbortController().signal;
  const answer = await peers.check(change, signal);
  assert.isFalse(answer.allowed);
  assert.deepEqual(received, [change]);
  assert.deepEqual(queries, [gatewayName, approverName]);
}

it('checks both website services by their exact installation DNS names',
  verifyPrivateNames, fixtureDeadlineMs);

/** A service, namespace or URL supplied by another installation cannot select a destination. */
async function rejectEndpointChanges()
{
  const { submission } = await temporaryWebsiteCredentials(testNamespace);
  const client = { local: submission.client, peer: submission.listener.cert };
  const listener = { local: submission.listener, peer: submission.client.cert };
  const target = { service: WebsiteService.Gateway, namespace: testNamespace };
  const local = { service: WebsiteService.Gateway };
  const origin = 'https://agent-gateway.admin-7.svc:44301';
  const { observe } = observedRefusal();
  const queries = localService();
  const otherHosts = [
    'https://agent-gateway.foreign.svc:44301',
    'https://agent-gateway.admin-7.svc:0',
    'https://127.0.0.1:44301',
    'https://approver.admin-7.svc:44301',
    'http://agent-gateway.admin-7.svc:44301',
    origin + '/personal-keys/verify',
    origin + '?other=endpoint',
  ];
  for (const address of otherHosts)
  {
    const send = websiteClient.bind(null, address, client, target);
    assert.throws(send);
  }
  const loopback = websiteClient.bind(null, 'https://127.0.0.1:44301', client, local);
  assert.throws(loopback);
  await rejects(websiteEndpoint(listener, observe, local));
  for (const namespace of ['', 'Admin', 'other', 'admin-7.svc', 'foreign/api', '*.svc'])
  {
    const destination = { ...target, namespace };
    const send = websiteClient.bind(null, origin, client, destination);
    assert.throws(send);
    await rejects(websiteEndpoint(listener, observe, destination));
  }
  assert.isEmpty(queries);
}

it('refuses a foreign namespace, a supplied URL and a loopback fallback before DNS',
  rejectEndpointChanges, fixtureDeadlineMs);

/** Trust in an issuer does not allow another role, a second purpose or another host. */
async function rejectMisissuedLeaves()
{
  const pair = await alternativeWebsiteLeaves(testNamespace);
  const { client, listener, wrongRole, multipleUses, wildcard, extraIp, otherService } = pair;
  const { received, observe } = observedRefusal();
  const target = { service: WebsiteService.Gateway, namespace: testNamespace };
  const address = 'https://agent-gateway.admin-7.svc:44301';
  const queries = localService();

  for (const peer of [multipleUses, wildcard, extraIp, otherService])
  {
    const identity = { local: client, peer: peer.cert };
    const check = websiteClient.bind(null, address, identity, target);
    assert.throws(check);
    const receiver = { local: peer, peer: client.cert };
    await rejects(websiteEndpoint(receiver, observe, target));
  }
  const unexpected = { local: wrongRole, peer: listener.cert };
  const request = websiteClient.bind(null, address, unexpected, target);
  assert.throws(request);
  const incorrect = { local: listener, peer: wrongRole.cert };
  await rejects(websiteEndpoint(incorrect, observe, target));
  assert.isEmpty(received);
  assert.isEmpty(queries);
}

it('refuses an otherwise trusted identity with an extra purpose, wrong role or extra address',
  rejectMisissuedLeaves, fixtureDeadlineMs);

/** A new leaf for the same role and host cannot replace the pinned peer during an exchange. */
async function enforceExactPins()
{
  const pair = await alternativeWebsiteLeaves(testNamespace);
  const { client, listener, otherClient, otherListener } = pair;
  const { received, observe } = observedRefusal();
  const signal = new AbortController().signal;
  const target = { service: WebsiteService.Gateway, namespace: testNamespace };
  const identity = { local: listener, peer: client.cert };
  const endpoint = await websiteEndpoint(identity, observe, target);
  localService();

  const body = JSON.stringify(change);
  assert.equal(await post(endpoint.url, otherClient, websitePath, body), 404);
  const otherPin = { local: client, peer: otherListener.cert };
  const wrong = websiteClient(endpoint.url, otherPin, target);
  await rejects(wrong(change, signal));
  assert.isEmpty(received);
  const expected = { local: client, peer: listener.cert };
  const correct = websiteClient(endpoint.url, expected, target);
  const answer = await correct(change, signal);
  assert.isFalse(answer.allowed);
  assert.deepEqual(received, [change]);
}

it('pins both website peers even when the same issuer signs another valid role certificate',
  enforceExactPins, fixtureDeadlineMs);

/** A receiver must reject a port that cannot appear explicitly in its client's HTTPS origin. */
async function rejectImplicitPort()
{
  const { submission } = await temporaryWebsiteCredentials();
  const { observe } = observedRefusal();
  const admin = { local: submission.client, peer: submission.listener.cert };
  const gateway = { local: submission.listener, peer: submission.client.cert };
  const implicitPort = 443;
  const send = { port: implicitPort, identity: admin };
  const receive = { port: implicitPort, identity: gateway };
  const client = configuredWebsiteClient.bind(null, send, WebsiteService.Gateway);
  const listener = configuredWebsiteListener.bind(null, receive, WebsiteService.Gateway, observe);
  assert.throws(client);
  assert.throws(listener);
}

it('requires an explicit private website service port at both ends',
  rejectImplicitPort, fixtureDeadlineMs);

const gatewayEndpoint = { service: WebsiteService.Gateway, namespace: testNamespace };

/** Issue two pairs with the same service names and keep them in separate disposable mounts. */
async function adminMounts()
{
  const first = await temporaryWebsiteCredentials(testNamespace);
  const second = await temporaryWebsiteCredentials(testNamespace);
  const admin = { local: first.submission.client, peer: first.submission.listener.cert };
  const other = { local: second.submission.client, peer: second.submission.listener.cert };
  const current = await websiteRoleVolume(admin);
  const foreign = await websiteRoleVolume(other);
  onTestFinished(current.close);
  onTestFinished(foreign.close);
  return { current, foreign, admin, other };
}

/** A trusted authority for one connection cannot select another role, installation or peer. */
async function checkWebsiteMount()
{
  const { current, admin, other } = await adminMounts();
  const identity = await mountedWebsiteIdentity(current.root, gatewayEndpoint, WebsiteRole.Admin);
  assert.isTrue(identity.local.cert.equals(admin.local.cert));
  assert.isTrue(identity.peer.equals(admin.peer));
  const wrong = { service: WebsiteService.Gateway, namespace: 'another' };
  await rejects(mountedWebsiteIdentity(current.root, wrong, WebsiteRole.Admin));
  await rejects(mountedWebsiteIdentity(current.root, gatewayEndpoint, WebsiteRole.Gateway));
  await rejects(mountedWebsiteIdentity(current.root, gatewayEndpoint, WebsiteRole.Reviewer));

  const swapped = { ...admin, peer: other.peer };
  const mount = await websiteRoleVolume(swapped);
  onTestFinished(mount.close);
  await rejects(mountedWebsiteIdentity(mount.root, gatewayEndpoint, WebsiteRole.Admin));
}

it('requires the expected installation and both public roles from the mounted website files',
  checkWebsiteMount, fixtureDeadlineMs);

/** The same certificate bytes copied outside this role are still forbidden as a source. */
async function refuseForeignLinks()
{
  const { current, admin } = await adminMounts();
  const clone = await websiteRoleVolume(admin);
  onTestFinished(clone.close);
  const key = 'tls.key';
  const mounted = join(current.root, key);
  await rm(mounted);
  await symlink(join(clone.revision, key), mounted);
  await rejects(mountedWebsiteIdentity(current.root, gatewayEndpoint, WebsiteRole.Admin));

  const certificate = 'tls.crt';
  const alias = join(current.root, 'copy');
  await link(join(clone.revision, certificate), alias);
  await rejects(mountedWebsiteIdentity(clone.root, gatewayEndpoint, WebsiteRole.Admin));
}

it('refuses unrelated website mounts and shared credential files',
  refuseForeignLinks, fixtureDeadlineMs);

/** Publicly readable, writable or excessive role files cannot become a service identity. */
async function refuseExtraMaterial()
{
  const { current, foreign, admin, other } = await adminMounts();
  const key = join(current.revision, 'tls.key');
  const readOnly = 0o440;
  for (const mode of [0o444, 0o640, 0o600])
  {
    await chmod(key, mode);
    await rejects(mountedWebsiteIdentity(current.root, gatewayEndpoint, WebsiteRole.Admin));
  }
  await chmod(key, readOnly);

  const extra = join(current.revision, 'ca.key');
  await writeFile(extra, 'unexpected file');
  await rejects(mountedWebsiteIdentity(current.root, gatewayEndpoint, WebsiteRole.Admin));

  const keyPair = [other.local.key, admin.local.key];
  const local = { ...other.local, key: Buffer.concat(keyPair) };
  const bundled = { ...other, local };
  const mount = await websiteRoleVolume(bundled);
  onTestFinished(mount.close);
  await rejects(mountedWebsiteIdentity(mount.root, gatewayEndpoint, WebsiteRole.Admin));
  await rm(join(foreign.revision, 'peer.crt'));
  await rejects(mountedWebsiteIdentity(foreign.root, gatewayEndpoint, WebsiteRole.Admin));
}

it('rejects incomplete or overexposed website mounts and additional private keys',
  refuseExtraMaterial, fixtureDeadlineMs);
