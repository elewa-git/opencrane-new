/** @file Stop a personal tool call if permission expires before its HTTPS peer is verified. */
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import type { RequestOptions } from 'node:https';
import { checkServerIdentity, type PeerCertificate } from 'node:tls';

import { it, vi } from 'vitest';

import { permit, selectedPersonalFixture, send } from './support/mcp-dispatch-fixture.ts';

const permissionWindowMs = 2_000;
const leaseWindowMs = 30_000;
const generousWindowMs = 60_000;

const Late = {
  Permission: 'access check',
  Lease: 'release',
  Network: 'shorter transport deadline',
} as const;

/** Finish the real TLS handshake after the permission window on an approved OAuth call. */
async function expiredDuringHandshake(late: typeof Late[keyof typeof Late])
{
  const { setup, remote, headers, accessMaterialReadCount } = await selectedPersonalFixture();
  const approved = await permit(setup, headers);
  const networkWindow = late === Late.Network ? leaseWindowMs / 2 : generousWindowMs;
  const sendDeadline = {
    deadline: performance.now() + generousWindowMs,
    expiresAt: Date.now() + networkWindow,
  };
  let certificates = 0;

  /** Leave the certificate checks intact and advance one clock just before the send. */
  function delayed(hostname: string, certificate: PeerCertificate)
  {
    certificates++;
    const failure = checkServerIdentity(hostname, certificate);
    if (late === Late.Permission)
    {
      const expired = performance.now() + permissionWindowMs;
      const clock = vi.spyOn(performance, 'now');
      clock.mockReturnValue(expired);
    }
    else
    {
      const expired = late === Late.Network ? sendDeadline.expiresAt : Date.now() + leaseWindowMs;
      const clock = vi.spyOn(Date, 'now');
      clock.mockReturnValue(expired);
    }
    return failure;
  }

  /** Observe the real connection to the reviewed test destination. */
  function request(url: URL, options: RequestOptions, receive: (reply: IncomingMessage) => void)
  {
    const start = remote.network.request;
    assert.ok(start);
    const settings = { ...options, checkServerIdentity: delayed };
    return start(url, settings, receive);
  }

  setup.dispatchOptions.remoteNetwork = { ...remote.network, request, sendDeadline };
  try
  {
    const response = await send(setup, approved);
    assert.equal(certificates, 1);
    assert.equal(accessMaterialReadCount(), 1);
    assert.equal(remote.received.length, 0);
    assert.equal(response.status, 502);
  }
  finally
  {
    vi.restoreAllMocks();
  }
  const replay = await send(setup, approved);
  assert.equal(replay.status, 403);
  assert.equal(remote.connections(), 1);
  assert.equal(accessMaterialReadCount(), 1);
}

const windows = Object.values(Late);
const checkWindow = it.each(windows);
checkWindow('withholds the OAuth header and body at the %s limit during TLS', expiredDuringHandshake);
