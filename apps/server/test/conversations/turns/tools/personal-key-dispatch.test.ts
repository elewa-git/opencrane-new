/** @file Follow a reviewed personal key from selection to a single permitted tool call. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { RequestOptions } from 'node:https';
import { checkServerIdentity, type PeerCertificate } from 'node:tls';

import { it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { requestReferenceSchema } from '@opencrane/events-fields';
import { toolCredentialReleaseSchema } from '@opencrane/events-tools-credentials/release';
import { changeConnectionSelection } from '@opencrane/tools-credentials-choice';
import { fixture } from '@opencrane/models-runtime-fixture';
import { oauthConfigurationFromFile } from '@opencrane/tools-accounts-oauth-settings/file';
import { savePersonalKey } from '@opencrane/tools-credentials-personal/save';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';
import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';

import { AccountCommand, keySaveWindowMs, stagedKey } from '../../../connections/account-examples.ts';
import { ActorId, HttpMethod } from '../../examples.ts';
import { personalKeyFixture } from '../../../support/connections/personal-key.ts';

const permitRequest = z.object({ requestId: requestReferenceSchema });
const quote = z.object({ actedAs: z.string(), quoteId: z.string() });
const toolReply = z.object({ result: z.object({ isError: z.boolean(), structuredContent: quote }) });

const permissionWindowMs = 2_000;

/** Review and choose a personal key, then obtain a fresh permit for the member's tool call. */
async function approvedCall()
{
  const runtime = await fixture();
  onTestFinished(runtime.close.bind(runtime));
  const setup = await personalKeyFixture(runtime);
  const policy = await setup.publish();
  assert.ok(policy.connectionId);
  await setup.grant(ActorId.Alice);
  await setup.grant('assistant', 'assistant');
  /** Stage the test credential and return only its private reference. */
  function stage()
  {
    return Promise.resolve(stagedKey);
  }
  let credentialReads = 0;
  /** Supply the verified account key for this approved dispatch. */
  function readAccessMaterial()
  {
    credentialReads += 1;
    return Promise.resolve(setup.accounts[0].key);
  }
  const custody = { stage, readAccessMaterial, network: setup.remote.network };
  const input = { action: AccountCommand.Create, serverId: setup.serverId, connectionId: policy.connectionId,
    profileId: AccountCommand.Profile, changeRef: randomUUID(), expectedSequence: 0,
    expectedGeneration: 0, appendUntil: Date.now() + keySaveWindowMs };
  const saved = await savePersonalKey(setup.nats.store, setup.binding, ActorId.Alice,
    { custody, db: setup.db, verify: setup.verify },
    { command: input, material: setup.accounts[0].key });
  const choice = await changeConnectionSelection(setup.nats.store, setup.binding, ActorId.Alice, {
    action: AccountCommand.Select, serverId: setup.serverId, connectionId: policy.connectionId,
    profileId: AccountCommand.Profile, profileRevision: saved.sequence, expectedSequence: 0,
    changeRef: randomUUID(),
  });
  const readers = turnToolReaders({ silo: 'test', store: setup.nats.store,
    binding: setup.binding });
  const offered = await buildTurnTools({ rows: [{ serverId: setup.serverId }],
    requesterId: ActorId.Alice, assistantId: 'assistant', baseMessageBytes: 0, ...readers });
  assert.equal(offered.length, 1);
  assert.equal(offered[0]?.serverId, setup.serverId);
  runtime.dispatchOptions.credentialDispatch = { db: setup.db, custody,
    loadConfiguration: oauthConfigurationFromFile(undefined) };
  const claims = { ...runtime.t, personalSelections: [{ serverId: setup.serverId,
    profileId: AccountCommand.Profile, selectionRevision: choice.sequence }] };
  const token = await runtime.sign(claims, 'decision-service');
  const member = policy.record.members[0]!;
  const headers = { ...runtime.headers, 'x-turn-token': token,
    'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call',
    'mcp-name': 'read_fixture_quote',
    'x-opencrane-gateway-generation': String(policy.record.generation),
    'x-opencrane-record-digest': policy.record.recordDigest,
    'x-opencrane-server-id': setup.serverId,
    'x-opencrane-connection-id': policy.connectionId,
    'x-opencrane-review-revision': String(member.entry.reviewRevision) };
  const body = JSON.stringify({ jsonrpc: '2.0', id: 'read', method: 'tools/call', params: {
    name: 'read_fixture_quote', arguments: { quoteId: 'DEMO-001' },
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {}, threadId: 'thread', callId: 'call-read' },
  } });
  const base = `${runtime.options.decisionUrl}`;
  const path = `/mcp/${setup.serverId}/${policy.connectionId}`;
  const permitted = await fetch(`${base}/authorize${path}`, { method: HttpMethod.Write, headers, body });
  assert.equal(permitted.status, 200, await permitted.text());
  const permit = permitted.headers.get('x-opencrane-mcp-permit');
  assert.ok(permit);
  assert.equal(credentialReads, 0);
  assert.equal(permit.includes(setup.accounts[0].key), false);
  const dispatchUrl = runtime.options.dispatchUrl + '/dispatch' + path;
  const dispatchHeaders = { 'content-type': 'application/json', 'x-opencrane-mcp-permit': permit };
  const request = { method: HttpMethod.Write, body, headers: dispatchHeaders };
  /** Count the reads made after the permission check, including any attempt to replay it. */
  function readCount()
  {
    return credentialReads;
  }
  return { runtime, setup, request, dispatchUrl, permit, readCount };
}

/** Authorise a tool call and reject a second dispatch with the same permit. */
async function releaseOwnVerifiedKey()
{
  const { setup, request, dispatchUrl, permit, readCount } = await approvedCall();
  const sent = await fetch(dispatchUrl, request);
  assert.equal(sent.status, 200);
  assert.equal(readCount(), 1);
  const text = await sent.text();
  assert.equal(text.includes(setup.accounts[0].key), false);
  const response = toolReply.parse(JSON.parse(text));
  assert.equal(response.result.isError, false);
  assert.equal(response.result.structuredContent.actedAs, 'account-a');
  assert.equal(response.result.structuredContent.quoteId, 'DEMO-001');
  await checkRelease(setup, permit);
  const replay = await fetch(dispatchUrl, request);
  assert.equal(replay.status, 403);
  assert.equal(readCount(), 1);
  const historyRows = await history(setup.nats.store, `mcp-${setup.serverId}`, 'test');
  assert.ok(historyRows.length > 4);
}

/** Match the saved credential release to the permit without recording the key. */
async function checkRelease(setup: Awaited<ReturnType<typeof personalKeyFixture>>, permit: string)
{
  const [payload] = permit.split('.');
  assert.ok(payload);
  const encoded = Buffer.from(payload, 'base64url');
  const decoded = permitRequest.parse(JSON.parse(encoded.toString()));
  const records: StoredEvent[] = [];
  for await (const row of setup.nats.store.readStream('credential-*'))
    records.push(row);
  assert.equal(records.length, 1);
  const released = toolCredentialReleaseSchema.parse(records[0]?.event.data);
  assert.equal(released.requestId, decoded.requestId);
  const stored = JSON.stringify(records);
  assert.equal(stored.includes(setup.accounts[0].key), false);
}
it('releases only the verified member key after a product review, save and selection',
  releaseOwnVerifiedKey, 120_000);

/** Delay TLS only after the key has been verified, selected and released for the approved call. */
async function lateBearerHandshake()
{
  const { runtime, setup, request, dispatchUrl, permit, readCount } = await approvedCall();
  let verified = 0;
  let sent = 0;

  /** Count complete HTTP writes, including any request whose reply failed. */
  function written()
  {
    sent++;
  }

  /** Finish the real certificate check once the remaining time has run out. */
  function delayed(hostname: string, certificate: PeerCertificate)
  {
    const failure = checkServerIdentity(hostname, certificate);
    verified++;
    const late = performance.now() + permissionWindowMs;
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(late);
    return failure;
  }

  /** Keep DNS, address pinning and HTTPS on the same loopback test service. */
  function connect(url: URL, options: RequestOptions, receive: (reply: IncomingMessage) => void)
  {
    const start = setup.remote.network.request;
    assert.ok(start);
    const settings = { ...options, checkServerIdentity: delayed };
    const outgoing = start(url, settings, receive);
    outgoing.once('finish', written);
    return outgoing;
  }

  runtime.dispatchOptions.remoteNetwork = { ...setup.remote.network, request: connect };
  try
  {
    const refused = await fetch(dispatchUrl, request);
    assert.equal(verified, 1);
    assert.equal(sent, 0);
    assert.equal(refused.status, 502);
  }
  finally
  {
    vi.restoreAllMocks();
  }

  await checkRelease(setup, permit);
  const replay = await fetch(dispatchUrl, request);
  assert.equal(replay.status, 403);
  assert.equal(readCount(), 1);
  assert.equal(verified, 1);
  assert.equal(sent, 0);
}

it('withholds a selected bearer key when permission expires during TLS', lateBearerHandshake);
