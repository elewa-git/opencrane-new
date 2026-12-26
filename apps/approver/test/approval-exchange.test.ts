/** @file Prove a personal key approval stays on one authenticated exchange without a key. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { once } from 'node:events';
import type { LookupFunction } from 'node:net';
import { connect } from 'node:tls';

import { afterEach, it, vi } from 'vitest';

import {
  ApprovalChannel, ApprovalIdentity, approvalReceipt, approvalReview,
} from '@opencrane/tools-credentials-approval/channel';
import type { KeyCheckReference } from '@opencrane/tools-credentials-verification/check.types';

import { approvalFixture } from '../../../infra/dev-stack/test/approval-exchange.ts';
import { accountReview } from './personal-key-history.ts';

afterEach(vi.restoreAllMocks);

const testNamespace = 'approval-test';
const serviceAddress = 'approver.approval-test.svc';

/** Resolve the test Service locally while leaving the TLS certificate and host checks intact. */
function localService()
{
  const queries: string[] = [];
  const resolver: { lookup: LookupFunction } = dns;
  const lookup: LookupFunction = function lookup(hostname, options, done)
  {
    queries.push(hostname);
    const address = '127.0.0.1';
    const family = 4;
    if (options.all)
    {
      const result = { address, family };
      done(null, [result]);
      return;
    }
    done(null, address, family);
  };
  const serviceLookup = vi.spyOn(resolver, 'lookup');
  serviceLookup.mockImplementation(lookup);
  return queries;
}

/** Only use the Service named in this installation's independent approval certificate. */
async function approvesInNamespace()
{
  const { store, approve, reference } = await accountReview();
  const review = vi.fn(approve);
  const peers = await approvalFixture(store, review, testNamespace);
  const queries = localService();
  const request = peers.client();
  const permit = await request(reference);
  await permit.confirm();
  assert.deepEqual(queries, [serviceAddress]);
  assert.deepEqual(review.mock.calls, [[reference]]);
}

it('uses the namespace Service name for both lookup and approval', approvesInNamespace);

/** Refuse a different namespace even if DNS points both names to the same listener. */
async function refusesOtherNamespace()
{
  const { store, approve, reference } = await accountReview();
  const review = vi.fn(approve);
  const peers = await approvalFixture(store, review, testNamespace);
  const queries = localService();
  const request = peers.client(peers.roles.gateway, peers.listener.port, 'another');
  await assert.rejects(request(reference));
  assert.deepEqual(queries, ['approver.another.svc']);
  assert.equal(review.mock.calls.length, 0);
}

it('rejects another namespace before sending a member reference', refusesOtherNamespace);

/** Reject a service address supplied in place of the trusted namespace before DNS. */
async function refusesServiceOverride()
{
  const saved = await accountReview();
  const peers = await approvalFixture(saved.store, saved.approve, testNamespace);
  const queries = localService();
  const client = peers.client.bind(undefined, peers.roles.gateway, peers.listener.port, serviceAddress);
  assert.throws(client);
  assert.deepEqual(queries, []);
}

it('rejects an arbitrary approval address before lookup', refusesServiceOverride);

/** Both peers must agree on the saved address without accepting it from the request. */
async function verifiesOnce()
{
  const { store, approve, reference } = await accountReview();
  const review = vi.fn(approve);
  const peers = await approvalFixture(store, review);
  const request = peers.client();
  const permit = await request(reference);
  assert.equal(permit.locator, 'https://mcp.example.test/identity');
  assert.equal(permit.toolName, 'identity');
  const first = permit.confirm();
  await assert.rejects(permit.confirm());
  await first;
  await assert.rejects(permit.confirm());
  assert.deepEqual(review.mock.calls, [[reference]]);
}
it('releases the matching reviewed identity once', verifiesOnce);

/** A restored grant cannot approve an outstanding request or be retried on its socket. */
async function checksGrant()
{
  const saved = await accountReview();
  const peers = await approvalFixture(saved.store, saved.approve);
  const request = peers.client();
  const permit = await request(saved.reference);
  await saved.revoke();
  await saved.grant();
  await assert.rejects(permit.confirm(), /Approval unavailable/);
  await assert.rejects(permit.confirm(), /Approval unavailable/);
  const replacement = await request(saved.reference);
  await replacement.confirm();
}
it('requires a new exchange after a grant change', checksGrant);

/** Refuse malformed input and lost connections before releasing the pending approval. */
async function disconnected()
{
  const { store, approve, reference } = await accountReview();
  const review = vi.fn(approve);
  const peers = await approvalFixture(store, review);
  const request = peers.client();
  const extended = { ...reference, locator: 'https://wrong.example' };
  await assert.rejects(request(extended));
  const foreign = { ...reference, silo: 'another' };
  await assert.rejects(request(foreign));
  assert.equal(review.mock.calls.length, 0);
  const permit = await request(reference);
  await peers.listener.close();
  await assert.rejects(permit.confirm(), /Approval unavailable/);
  assert.deepEqual(review.mock.calls, [[reference]]);
}
it('cannot confirm after losing Approver or select another silo', disconnected);

/** No foreign or anonymous peer may cause either side to look up a saved registration. */
async function checksRoles()
{
  const { store, approve, reference } = await accountReview();
  const review = vi.fn(approve);
  const peers = await approvalFixture(store, review);
  const read = vi.spyOn(store, 'readStream');
  const other = await peers.foreign();
  const submission = await peers.submission();
  const foreignClient = peers.client(other.gateway);
  await assert.rejects(foreignClient(reference));
  const options = { host: '127.0.0.1', port: peers.listener.port, ca: peers.roles.approver.ca };
  const anonymous = connect(options);
  /** Reject a failed handshake without logging peer diagnostics. */
  function refuse()
  {
    anonymous.destroy();
  }
  anonymous.once('error', refuse);
  const closed = Promise.withResolvers<void>();
  anonymous.once('close', closed.resolve);
  await closed.promise;
  assert.throws(peers.client.bind(undefined, submission.server));
  assert.throws(peers.client.bind(undefined, submission.gateway));
  assert.throws(peers.client.bind(undefined, peers.roles.approver));
  assert.equal(read.mock.calls.length, 0);
  assert.equal(review.mock.calls.length, 0);
}
it('refuses anonymous, swapped, candidate and foreign identities before any lookup', checksRoles);

/** A rejected message produces no diagnostics, identifiers or credentials on the socket. */
async function malformedRequest(message: string)
{
  const { store, approve } = await accountReview();
  const review = vi.fn(approve);
  const peers = await approvalFixture(store, review);
  const { gateway } = peers.roles;
  const options = { ...gateway, host: '127.0.0.1', port: peers.listener.port };
  const socket = connect(options);
  await once(socket, 'secureConnect');
  const replies: Buffer[] = [];
  function collect(chunk: Buffer)
  {
    replies.push(chunk);
  }
  socket.on('data', collect);
  socket.write(message);
  await once(socket, 'close');
  assert.equal(replies.length, 0);
  assert.equal(review.mock.calls.length, 0);
}
const unexpectedMessages = [
  '{"material":"forbidden"}\n',
  'x'.repeat(2_049),
  '[]\n[]\n',
];
const refuseMalformed = it.each(unexpectedMessages);
refuseMalformed('closes without replying to a malformed or unsolicited message', malformedRequest);

/** Only the verification agent can release one credential to the reviewed MCP. */
async function verifiesThroughGateway()
{
  const { store, approve, reference } = await accountReview();
  const review = vi.fn(approve);
  const peers = await approvalFixture(store, review);
  const tool = await peers.mcp();
  const candidate = { ...reference, material: 'synthetic-gateway-only' };
  const account = await tool.verify(candidate);
  assert.equal(account, 'member-one');
  assert.deepEqual(tool.requests, ['Bearer synthetic-gateway-only']);
  assert.deepEqual(review.mock.calls, [[reference]]);
}
it('sends the candidate only to the reviewed MCP after final confirmation', verifiesThroughGateway);

/** A change to the grant while DNS is pending must prevent the actual HTTPS request. */
async function revokedDuringLookup()
{
  const saved = await accountReview();
  const peers = await approvalFixture(saved.store, saved.approve);
  async function replaceGrant()
  {
    await saved.revoke();
    await saved.grant();
  }
  const tool = await peers.mcp(replaceGrant);
  const candidate = { ...saved.reference, material: 'synthetic-gateway-only' };
  await assert.rejects(tool.verify(candidate), /Approval unavailable/);
  assert.deepEqual(tool.requests, []);
}
it('withholds the candidate after a grant changes during DNS', revokedDuringLookup);

/** Repeating a reviewed reference and request nonce cannot move the confirmation to another Pod. */
async function replayOnReplica()
{
  const { store, approve, reference } = await accountReview();
  const peers = await approvalFixture(store, approve);
  const { gateway } = peers.roles;
  const nonce = randomUUID();
  const { silo, memberId, serverId, connectionId, sequence } = reference;

  /** Ask each replica for the same reference over an independent TLS connection. */
  async function begin(port: number)
  {
    const options = { ...gateway, host: '127.0.0.1', port };
    const socket = connect(options);
    await once(socket, 'secureConnect');
    const channel = new ApprovalChannel(socket, ApprovalIdentity.Approver);
    channel.send([nonce, silo, memberId, serverId, connectionId, sequence]);
    const reply = await channel.read();
    const [echo, challenge, digest] = approvalReview.parse(reply);
    assert.equal(echo, nonce);
    return { channel, challenge, digest };
  }

  const replica = await peers.replica();
  const original = await begin(peers.listener.port);
  const second = await begin(replica.port);
  assert.equal(second.digest, original.digest);
  assert.notEqual(second.challenge, original.challenge);
  second.channel.send([original.challenge]);
  await assert.rejects(second.channel.read());
  original.channel.send([original.challenge]);
  const reply = await original.channel.read();
  assert.deepEqual(approvalReceipt.parse(reply), [nonce, original.challenge]);
  original.channel.accepted();
}
it('rejects a challenge from another replica for the same reference', replayOnReplica);

/** A second reader must find the exact same registration before Gateway can resolve DNS. */
async function differentReview()
{
  const { store, approve, reference } = await accountReview();
  async function mismatch(input: KeyCheckReference)
  {
    const permit = await approve(input);
    return { ...permit, reviewDigest: '0'.repeat(64) };
  }
  const peers = await approvalFixture(store, mismatch);
  const request = peers.client();
  await assert.rejects(request(reference), /Approval unavailable/);
}
it('rejects a different saved review without trusting a peer-selected destination', differentReview);

/** Never release a credential when the final confirmation takes longer than its time limit. */
async function lateApproval()
{
  const { store, approve, reference } = await accountReview();
  const waiting = Promise.withResolvers<void>();
  async function slow(input: KeyCheckReference)
  {
    const permit = await approve(input);
    async function confirm()
    {
      await waiting.promise;
      await permit.confirm();
    }
    return { ...permit, confirm };
  }
  const peers = await approvalFixture(store, slow);
  const tool = await peers.mcp();
  const candidate = { ...reference, material: 'synthetic-gateway-only' };
  try
  {
    await assert.rejects(tool.verify(candidate), /Approval unavailable/);
    assert.deepEqual(tool.requests, []);
  }
  finally
  {
    waiting.resolve();
  }
}
it('rejects a stalled confirmation without sending the candidate', lateApproval);

/** Closing an outstanding review must interrupt DNS before any outgoing connection. */
async function interruptedLookup()
{
  const { store, approve, reference } = await accountReview();
  const peers = await approvalFixture(store, approve);
  const waiting = Promise.withResolvers<void>();
  async function lost()
  {
    await peers.listener.close();
    await waiting.promise;
  }
  const tool = await peers.mcp(lost);
  const candidate = { ...reference, material: 'synthetic-gateway-only' };
  try
  {
    await assert.rejects(tool.verify(candidate), /discovery_timeout/);
    assert.deepEqual(tool.requests, []);
  }
  finally
  {
    waiting.resolve();
  }
}
it('stops DNS resolution when Approver leaves the exchange', interruptedLookup);
