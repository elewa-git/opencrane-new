/** @file Refuse partial website settings before the Gateway can open a port or resolve a peer. */
import { rejects } from 'node:assert/strict';
import { once } from 'node:events';
import { connect, Server, type Socket } from 'node:net';

import { afterEach, assert, it, onTestFinished, vi } from 'vitest';

import { temporaryWebsiteCredentials } from '../../../../infra/dev-stack/key-check-certificates.ts';
import { localService } from '../../../../infra/dev-stack/test/service-name.ts';
import { startWebsiteGateway } from '../../src/permissions/website-listener.ts';

afterEach(vi.restoreAllMocks);

const silo = 'sandbox';
const namespace = 'example-3';
const address = '127.0.0.1';
const testDeadlineMs = 30_000;

/** Keep the four roles independent and retain only the Gateway's two private keys. */
async function gatewayRoles()
{
  const { submission, approval } = await temporaryWebsiteCredentials(namespace);
  const receive = { local: submission.listener, peer: submission.client.cert };
  const refer = { local: approval.client, peer: approval.listener.cert };
  const listener = { namespace, address, identity: receive, port: 0 };
  const approver = { namespace, identity: refer, port: 46111 };
  return { listener, approver };
}

/** No role may select only a namespace or only a Pod IP, or a wildcard address. */
async function rejectPartialSettings()
{
  const { listener, approver } = await gatewayRoles();
  const { identity, port } = listener;
  const invalid = [
    { identity, port, namespace }, { identity, port, address },
    { ...listener, address: '::' }, { ...listener, address: '0.0.0.0' },
    { ...listener, address: '::ffff:0.0.0.0' }, { ...listener, address: 'fe80::2%eth0' },
    { ...listener, address: 'gateway.example-3.svc' }, { ...listener, port: -1 },
    { ...listener, port: 65_536 }, { ...listener, port: 1.1 },
  ];
  const dns = localService();
  const calls = vi.spyOn(Server.prototype, 'listen');
  for (const candidate of invalid)
    await rejects(startWebsiteGateway(silo, candidate, approver));
  for (const port of [0, -1, 65_536, NaN, 1.1])
  {
    const endpoint = { ...approver, port };
    await rejects(startWebsiteGateway(silo, listener, endpoint));
  }
  assert.isEmpty(dns);
  assert.equal(calls.mock.calls.length, 0);
}

it('refuses partial network settings before opening the website listener',
  rejectPartialSettings, testDeadlineMs);

/** The caller and listener must belong to a single installation but have different trust roots. */
async function rejectMixedRoles()
{
  const { listener, approver } = await gatewayRoles();
  const dns = localService();
  const calls = vi.spyOn(Server.prototype, 'listen');
  const changed = { ...approver, namespace: 'other-installation' };
  await rejects(startWebsiteGateway(silo, listener, changed));
  const reused = { ...approver, identity: listener.identity };
  await rejects(startWebsiteGateway(silo, listener, reused), /separate/);
  const mismatched = { ...approver.identity.local, key: listener.identity.local.key };
  const identity = { ...approver.identity, local: mismatched };
  const invalid = { ...approver, identity };
  await rejects(startWebsiteGateway(silo, listener, invalid));
  await rejects(startWebsiteGateway('', listener, approver));
  assert.isEmpty(dns);
  assert.equal(calls.mock.calls.length, 0);
}

it('requires both separate Gateway identities in the same website installation',
  rejectMixedRoles, testDeadlineMs);

/** Wait for the test peer to disconnect without retaining any socket event arguments. */
async function peerClosed(peer: Socket): Promise<void>
{
  await once(peer, 'close');
}

/** Stopping a website listener must release clients that have yet to present a certificate. */
async function interruptHandshake()
{
  const { listener, approver } = await gatewayRoles();
  const gateway = await startWebsiteGateway(silo, listener, approver);
  onTestFinished(gateway.close);
  assert.equal(gateway.address, address);
  const peer = connect(gateway.port, gateway.address);
  try
  {
    await once(peer, 'connect');
    const closed = peerClosed(peer);
    const stopping = gateway.close();
    assert.strictEqual(gateway.close(), stopping);
    await stopping;
    await closed;
  }
  finally
  {
    peer.destroy();
  }
}

it('closes a pending website TLS handshake on shutdown', interruptHandshake, testDeadlineMs);
