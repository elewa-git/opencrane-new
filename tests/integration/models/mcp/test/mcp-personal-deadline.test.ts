/** @file Check a personal tool call from permission through TLS to the saved delivery result. */
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RequestOptions } from 'node:https';
import { checkServerIdentity, type PeerCertificate } from 'node:tls';

import { it, onTestFinished, vi } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { DecisionEventType } from '@opencrane/events-decisions';
import {
  ToolDispatchEvidence, ToolDispatchOutcome, toolDispatchRecordedDataSchema,
} from '@opencrane/events-tools-calls/dispatch';
import { exchangeRemote, prepareRemote } from '@opencrane/isolation-network-https';

import {
  body, permit, requestFromPermit, selectedPersonalFixture, send,
} from '@opencrane/models-mcp-fixture/dispatch';
import { remoteFixture } from '@opencrane/models-mcp-fixture/remote';

const permissionWindowMs = 2_000;
const leaseWindowMs = 30_000;
const generousWindowMs = 60_000;

const Late = {
  AccessWindow: 'access check',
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
    if (late === Late.AccessWindow)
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

/** Disconnect the caller while the outbound socket still waits for its pinned address. */
async function cancelledConnection()
{
  const { setup, remote, headers, accessMaterialReadCount } = await selectedPersonalFixture();
  const approved = await permit(setup, headers);
  const caller = new AbortController();
  const stopped = Promise.withResolvers<Error>();
  let attempts = 0;

  /** Hold the handshake until the dispatcher notices its client has gone. */
  function pending()
  {
    caller.abort();
  }

  function request(url: URL, options: RequestOptions, receive: (reply: IncomingMessage) => void)
  {
    attempts++;
    const start = remote.network.request;
    assert.ok(start);
    const settings = { ...options, lookup: pending };
    const outgoing = start(url, settings, receive);
    outgoing.once('error', stopped.resolve);
    return outgoing;
  }

  setup.dispatchOptions.remoteNetwork = { ...remote.network, request };
  const dispatch = setup.options.dispatchUrl + '/dispatch/mcp/fixture/installed';
  const permitHeaders = {
    'x-opencrane-mcp-permit': approved,
    'content-type': 'application/json',
  };
  const options = { method: 'POST', headers: permitHeaders, body, signal: caller.signal };
  const result = fetch(dispatch, options);
  await assert.rejects(result, { name: 'AbortError' });
  const cause = await stopped.promise;
  assert.equal(cause.name, 'AbortError');
  assert.equal(attempts, 1);
  assert.equal(remote.connections(), 0);
  assert.equal(accessMaterialReadCount(), 1);
}

it('cancels the pending personal HTTPS connection when the caller leaves', cancelledConnection);

/** Refuse cancellation from the installed transport even when the caller is still present. */
async function alreadyCancelled()
{
  const { setup, remote, headers } = await selectedPersonalFixture();
  const approved = await permit(setup, headers);
  let attempts = 0;
  function refused(): never
  {
    attempts++;
    throw new Error('An abandoned request started a connection');
  }

  const sendDeadline = {
    deadline: performance.now() + generousWindowMs,
    expiresAt: Date.now() + generousWindowMs,
    signal: AbortSignal.abort(),
  };
  setup.dispatchOptions.remoteNetwork = { ...remote.network, request: refused, sendDeadline };
  const response = await send(setup, approved);
  assert.equal(response.status, 502);
  assert.equal(attempts, 0);
  assert.equal(remote.connections(), 0);
}

it('keeps an earlier cancellation when the caller still has permission', alreadyCancelled);

/** The handshake limit stops before the independent response deadline. */
async function pendingReply()
{
  const cancellation = new AbortController();
  const signal = cancellation.signal;
  let listeners: number | undefined;
  let deadline = 0;

  /** Wait for the send deadline before replying, while the normal call timeout still allows it. */
  function receive(request: IncomingMessage, response: ServerResponse)
  {
    request.resume();
    listeners = getEventListeners(signal, 'abort').length;
    cancellation.abort();

    function reply()
    {
      response.setHeader('content-type', 'application/json');
      response.end('{}');
    }

    const wait = Math.ceil(deadline - performance.now());
    setTimeout(reply, wait);
  }

  const remote = await remoteFixture(false, receive);
  onTestFinished(remote.close);
  const timeout = AbortSignal.timeout(leaseWindowMs);
  const target = await prepareRemote('https://mcp.example.test/mcp', remote.network, timeout);
  deadline = performance.now() + permissionWindowMs;
  const sendDeadline = { deadline, expiresAt: Date.now() + generousWindowMs, signal };
  const network = { ...remote.network, sendDeadline };
  const post = { raw: '{}', headers: { 'content-type': 'application/json' } };
  const checks = { maximumBytes: 100 };
  const reply = await exchangeRemote(target, post, network, timeout, checks);
  assert.equal(listeners, 0);
  assert.equal(reply.data.toString(), '{}');
  assert.equal(remote.connections(), 1);
}

it('removes the cancellation listener and keeps the reply timeout after send', pendingReply);

/** The result must match the observer attached at admission, even if the peer loses its reply. */
async function recordsFinalSend(lostReply: boolean)
{
  const material = 'local-credential-for-observer';
  const context = await selectedPersonalFixture(undefined, material);
  const { setup, remote, headers, accessMaterialReadCount } = context;
  const approved = await permit(setup, headers);
  const requestId = requestFromPermit(approved);
  assert.equal(approved.includes(material), false);
  assert.equal(accessMaterialReadCount(), 0);
  if (lostReply)
    remote.reset();

  const reply = await send(setup, approved);
  const text = await reply.text();
  assert.equal(reply.status, lostReply ? 502 : 200);
  assert.equal(text.includes(material), false);
  const repeated = await send(setup, approved);
  assert.equal(repeated.status, 403);
  assert.equal(accessMaterialReadCount(), 1);
  assert.equal(remote.received.length, 1);
  const sent = remote.received[0];
  assert.ok(sent);
  assert.ok(sent.headers.authorization === 'Bearer ' + material);
  assert.equal(sent.raw.includes(material), false);

  const rows = await history(setup.nats.store, 'decision-' + requestId, 'test');
  function isStart(row: StoredEvent)
  {
    return row.event.type === DecisionEventType.ToolDispatchStarted;
  }
  function isResult(row: StoredEvent)
  {
    return row.event.type === DecisionEventType.ToolDispatchRecorded;
  }
  const starts = rows.filter(isStart);
  const results = rows.filter(isResult);
  assert.equal(starts.length, 1);
  assert.equal(results.length, 1);
  const outcome = toolDispatchRecordedDataSchema.parse(results[0]?.event.data);
  assert.equal(outcome.requestId, requestId);
  assert.equal(outcome.adapter?.startId, starts[0]?.event.id);
  const expected = lostReply ? ToolDispatchOutcome.OutcomeUnknown : ToolDispatchOutcome.Responded;
  const evidence = lostReply
    ? ToolDispatchEvidence.AdapterTransportUncertain
    : ToolDispatchEvidence.AdapterResponseReceived;
  assert.equal(outcome.outcome, expected);
  assert.equal(outcome.evidence, evidence);
  const stored = JSON.stringify(rows);
  assert.equal(stored.includes(material), false);
}

const checkResult = it.each([false, true]);
checkResult('binds one private send to the saved start (reply lost %s)', recordsFinalSend);
