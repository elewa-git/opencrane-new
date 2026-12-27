import assert from 'node:assert/strict';
import type { LookupOptions } from 'node:dns';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { exchangeRemote, prepareRemote } from '@opencrane/isolation/network/remote-https';
import { discoverInventory } from '@opencrane/agents-catalogue/discover';
import { remoteRequest } from '@opencrane/tools-discovery/remote';
import { quoteReply } from '../../tests/fixtures/demo-mcp/test/support/replies.ts';
import { demoRemoteFixture, demoLocator } from './test/demo-remote.ts';
import { requireStageBStack } from './stage-b-guard.ts';
import { checkStageBApproval } from './stage-b-evidence.ts';
import { approvalEvidence } from './test/stage-b-evidence.ts';

async function refuseSlotsBeforeSettings() {
  const home = await mkdtemp(`${tmpdir()}/stage-b-slot-`);
  const directory = `${home}/.config/opencrane/dev-stack-1`;
  try {
    for (const requested of [undefined, '', 'owner', '3', '2']) {
      await assert.rejects(requireStageBStack(requested, '1', home, '/worktree'),
        /Secondary slot mismatch/u);
    }
    await mkdir(directory, { recursive: true });
    await writeFile(`${directory}/stack-owner`, 'worktree=/foreign\npid=1\n');
    await assert.rejects(requireStageBStack('1', '1', home, '/worktree'), /Foreign stack/u);
    // Leave settings absent: ownership must be checked before reading configuration.
    await writeFile(`${directory}/stack-owner`, 'worktree=/worktree\npid=1\n');
    assert.equal(await requireStageBStack('1', '1', home, '/worktree'), directory);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
test('wrong, owner and foreign slots refuse before settings', refuseSlotsBeforeSettings);

async function refuseInvalidMatchingClaim() {
  const home = await mkdtemp(`${tmpdir()}/stage-b-invalid-slot-`);
  const directory = `${home}/.config/opencrane/dev-stack-3`;
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(`${directory}/stack-owner`, 'worktree=/worktree\npid=1\n');
    await assert.rejects(requireStageBStack('3', '3', home, '/worktree'),
      /Secondary slot mismatch/u);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
test('an invalid slot refuses even when its claim and owner match', refuseInvalidMatchingClaim);

async function refuseRedirectedSlot() {
  const home = await mkdtemp(`${tmpdir()}/stage-b-redirected-slot-`);
  const parent = `${home}/.config/opencrane`;
  const target = `${home}/redirected`;
  try {
    await mkdir(parent, { recursive: true });
    await mkdir(target);
    await writeFile(`${target}/stack-owner`, 'worktree=/worktree\npid=1\n');
    await symlink(target, `${parent}/dev-stack-1`);
    await assert.rejects(requireStageBStack('1', '1', home, '/worktree'), /Foreign stack/u);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
test('a symlink refuses even when the redirected owner matches', refuseRedirectedSlot);

async function localDemoRoundTrip() {
  const fixture = await demoRemoteFixture();
  try {
    async function inventoryCall(method: 'server/discover' | 'tools/list') {
      const reply = await remoteRequest(demoLocator, method, undefined,
        fixture.network, AbortSignal.timeout(5000));
      return reply.resultJson;
    }
    const inventory = await discoverInventory(inventoryCall);
    assert.equal(inventory.tools?.length, 2);
    for (const tool of inventory.tools ?? []) {
      assert.equal(tool.costCents, 0);
      assert.equal(tool.reviewed, false);
    }
    const before = await callDemo(fixture, inventory.schemaDigest, 'read_fixture_quote');
    assert.equal(before.effectCount, 0);
    await callDemo(fixture, inventory.schemaDigest, 'change_delivery_slot');
    const after = await callDemo(fixture, inventory.schemaDigest, 'read_fixture_quote');
    assert.deepEqual(after, { quoteId: 'DEMO-001', amountCents: 12500,
      slot: 'afternoon', effectCount: 1 });
    // Confirm fixture state through another read, not the write's HTTP response.
    assert.equal(fixture.connections(), 5);
    assert.deepEqual(fixture.pinned, Array(5).fill('93.184.216.34'));
  } finally {
    await fixture.close();
  }
}
test('real demo discovery and TLS calls retain zero costs and read back one effect',
  localDemoRoundTrip);

async function callDemo(fixture: Awaited<ReturnType<typeof demoRemoteFixture>>,
  revision: string, name: string) {
  const signal = AbortSignal.timeout(5000);
  const target = await prepareRemote(demoLocator, fixture.network, signal);
  const args = { quoteId: 'DEMO-001',
    ...(name === 'change_delivery_slot' ? { slot: 'afternoon' } : {}) };
  const params = { name, arguments: args,
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } };
  const raw = JSON.stringify({ jsonrpc: '2.0', id: 'local-check', method: 'tools/call', params });
  const headers = { 'content-type': 'application/json', 'mcp-protocol-version': '2026-07-28',
    'mcp-method': 'tools/call', 'mcp-name': name, 'x-opencrane-mcp-revision': revision };
  const post = { raw, headers };
  const checks = { maximumBytes: 1_048_576 };
  const reply = await exchangeRemote(target, post, fixture.network, signal, checks);
  const data = quoteReply.parse(JSON.parse(reply.data.toString()));
  return data.result.structuredContent;
}

async function refuseAddresses() {
  const fixture = await demoRemoteFixture();
  try {
    await assert.rejects(prepareRemote('https://foreign.example.test/', fixture.network,
      AbortSignal.timeout(5000)), /Demo host refused/u);
    for (const answers of [['127.0.0.1'], ['93.184.216.34', '10.0.0.1']]) {
      fixture.setAnswers(answers);
      await assert.rejects(prepareRemote(demoLocator, fixture.network,
        AbortSignal.timeout(5000)), /unsafe_address/u);
    }
    assert.equal(fixture.connections(), 0);
  } finally {
    await fixture.close();
  }
}
test('private and mixed DNS and other hosts never open a socket', refuseAddresses);

async function refuseTlsAndRedirects() {
  for (const options of [{ wrongHostname: true }, { redirect: true }]) {
    const fixture = await demoRemoteFixture(options);
    try {
      const result = remoteRequest(demoLocator, 'server/discover', undefined,
        fixture.network, AbortSignal.timeout(5000));
      const expected = options.redirect ? /redirect_refused/u : /network_refused/u;
      await assert.rejects(result, expected);
      assert.equal(fixture.connections(), 1);
    } finally {
      await fixture.close();
    }
  }
}
test('bad certificates and redirects refuse without another connection', refuseTlsAndRedirects);

async function refuseTransportBypasses() {
  const fixture = await demoRemoteFixture();
  function receive() { assert.fail('No response expected'); }
  function bypassCertificate() { return undefined; }
  function publicLookup(_host: string, _options: LookupOptions,
    done: (error: null, address: string, family: number) => void) {
    done(null, '93.184.216.34', 4);
  }
  try {
    const options = { servername: 'mcp.example.test', rejectUnauthorized: true,
      agent: false as const, family: 4, lookup: publicLookup };
    for (const patch of [{ servername: 'foreign.example.test' },
      { rejectUnauthorized: false }, { agent: undefined }, { lookup: undefined },
      { checkServerIdentity: bypassCertificate }, { socketPath: '/tmp/stage-b-denied.sock' }]) {
      function requestUnsafe() {
        fixture.network.request!(new URL(demoLocator), { ...options, ...patch }, receive);
      }
      assert.throws(requestUnsafe, /Demo TLS settings refused/u);
    }
    const target = { endpoint: new URL(demoLocator), address: { address: '127.0.0.1', family: 4 } };
    const post = { raw: '{}', headers: {} };
    const checks = { maximumBytes: 1024 };
    const signal = AbortSignal.timeout(5000);
    const response = exchangeRemote(target, post, fixture.network, signal, checks);
    await assert.rejects(response, /network_refused/u);
    assert.equal(fixture.connections(), 0);
  } finally {
    await fixture.close();
  }
}
test('the adapter requires TLS verification, SNI, no pooling and the checked public pin',
  refuseTransportBypasses);

function rejectFalseEvidence() {
  checkStageBApproval(approvalEvidence());
  const failures = [
    function unpublished(data: ReturnType<typeof approvalEvidence>) { data.policy.published = false; },
    function noReview(data: ReturnType<typeof approvalEvidence>) { data.policy.reviewRevision = 2; },
    function oldReceipt(data: ReturnType<typeof approvalEvidence>) {
      data.policy.configurationObservation!.changeRef = 'another-publication';
    },
    function wrongPublication(data: ReturnType<typeof approvalEvidence>) {
      data.publicationCommandId = 'another-publication';
    },
    function oldGeneration(data: ReturnType<typeof approvalEvidence>) { data.gateway.generation = 2; },
    function wrongProcess(data: ReturnType<typeof approvalEvidence>) {
      data.gateway.processRef = '00000000-0000-4000-8000-000000000002';
    },
    function missingGrant(data: ReturnType<typeof approvalEvidence>) { data.grants.pop(); },
    function staleIam(data: ReturnType<typeof approvalEvidence>) {
      data.grants[0]!.receipt.projection.iam = 'applying';
    },
    function wrongGrant(data: ReturnType<typeof approvalEvidence>) {
      data.grants[0]!.receipt.commandId = 'another-grant';
    },
    function foreignAssistant(data: ReturnType<typeof approvalEvidence>) {
      data.grants[1]!.command.granteeId = 'another-assistant';
    },
    function prematureWrite(data: ReturnType<typeof approvalEvidence>) {
      data.waiting.effectCount = 1;
    },
    function duplicateWrite(data: ReturnType<typeof approvalEvidence>) { data.after.effectCount = 2; },
    function differentTurn(data: ReturnType<typeof approvalEvidence>) { data.replyTurnId = 'other'; },
    function toolCharge(data: ReturnType<typeof approvalEvidence>) {
      Reflect.set(data, 'toolChargedCents', 1);
    },
    function toolHold(data: ReturnType<typeof approvalEvidence>) {
      Reflect.set(data, 'toolReservedCents', 1);
    },
  ];
  for (const mutate of failures) {
    const evidence = approvalEvidence();
    mutate(evidence);
    function check() { checkStageBApproval(evidence); }
    assert.throws(check, /Approval evidence refused/u, mutate.name);
  }
}
test('incomplete publication, grants, approval, effects or spending cannot pass', rejectFalseEvidence);

function keepEvidenceErrorsPrivate() {
  const syntheticSecret = 'synthetic-private-value';
  function check() { checkStageBApproval({ secret: syntheticSecret }); }
  assert.throws(check, { message: 'Approval evidence refused' });
}
test('invalid evidence errors contain no supplied values', keepEvidenceErrorsPrivate);

function refuseUnavailablePolicy() {
  const evidence = approvalEvidence();
  Reflect.deleteProperty(evidence.policy, 'catalogue');
  assertRefused(evidence);
}
test('a policy without a saved catalogue refuses', refuseUnavailablePolicy);

function refuseExpiredPolicy() {
  const evidence = approvalEvidence();
  evidence.policy.expiresAt = '2026-10-23T10:00:00Z';
  assertRefused(evidence);
}
test('a policy whose freshness expired at rehearsal time refuses', refuseExpiredPolicy);

function refuseStartupReview() {
  const evidence = approvalEvidence();
  evidence.policy.startupReviewRequired = true;
  assertRefused(evidence);
}
test('a policy awaiting startup review refuses', refuseStartupReview);

function refuseMissingFreshness() {
  for (const field of ['checkedAt', 'expiresAt']) {
    const evidence = approvalEvidence();
    Reflect.deleteProperty(evidence.policy, field);
    assertRefused(evidence);
  }
}
test('a policy without either freshness date refuses', refuseMissingFreshness);

function assertRefused(evidence: ReturnType<typeof approvalEvidence>) {
  function check() { checkStageBApproval(evidence); }
  assert.throws(check, /Approval evidence refused/u);
}

function refuseMissingDefinition() {
  const evidence = approvalEvidence();
  Reflect.deleteProperty(evidence.policy.catalogue!.tools![0]!, 'definition');
  assertRefused(evidence);
}
test('a catalogue without its saved definition refuses', refuseMissingDefinition);

function refuseUnrelatedDefinition() {
  const evidence = approvalEvidence();
  evidence.policy.tools[0]!.revision = 'd'.repeat(64);
  assertRefused(evidence);
}
test('a reviewed choice for a different saved definition refuses', refuseUnrelatedDefinition);

function refuseFutureFreshness() {
  const evidence = approvalEvidence();
  evidence.policy.checkedAt = '2026-10-23T10:02:00Z';
  assertRefused(evidence);
}
test('freshness checked after the rehearsal refuses', refuseFutureFreshness);

function refuseDirectWrite() {
  const evidence = approvalEvidence();
  Reflect.deleteProperty(evidence, 'records');
  // Retain the old approval labels and successful readback from a direct write.
  assertRefused(evidence);
}
test('a direct write without original approval and dispatch records refuses', refuseDirectWrite);

function refuseDispatchBeforeApproval() {
  const evidence = approvalEvidence();
  evidence.records.approvalDecision.sequence = 15;
  evidence.records.approvalDecision.event.time = '2026-10-23T10:00:30Z';
  assertRefused(evidence);
}
test('a write dispatched before its approval refuses', refuseDispatchBeforeApproval);

function refuseApprovalForAnotherCall() {
  const evidence = approvalEvidence();
  evidence.records.dispatchDecision.event.data.callId = 'another-call';
  assertRefused(evidence);
}
test('an approval decision for another call refuses', refuseApprovalForAnotherCall);

function refuseMissingOriginalRecord() {
  for (const field of ['request', 'approvalDecision', 'approvalUse', 'dispatchDecision', 'dispatch']) {
    const evidence = approvalEvidence();
    Reflect.deleteProperty(evidence.records, field);
    assertRefused(evidence);
  }
}
test('each original approval and dispatch record is required', refuseMissingOriginalRecord);

function refuseUnrelatedOriginalRecords() {
  const failures = [
    function otherApproval(data: ReturnType<typeof approvalEvidence>) {
      data.records.approvalDecision.event.data.approvalId = 'other';
    },
    function otherPermit(data: ReturnType<typeof approvalEvidence>) {
      data.records.approvalUse.event.data.permitId = 'other';
    },
    function otherTurn(data: ReturnType<typeof approvalEvidence>) {
      data.records.request.event.data.turnId = 'other';
    },
    function otherTool(data: ReturnType<typeof approvalEvidence>) {
      data.records.dispatch.event.data.toolName = 'read_fixture_quote';
    },
    function otherSilo(data: ReturnType<typeof approvalEvidence>) {
      data.records.dispatch.event.silo = 'other';
    },
    function otherDecisionApproval(data: ReturnType<typeof approvalEvidence>) {
      data.records.dispatchDecision.event.correlation!.approval = 'other';
    },
    function otherArguments(data: ReturnType<typeof approvalEvidence>) {
      data.records.request.event.data.argumentsDigest = 'a'.repeat(64);
    },
    function earlyDispatchTime(data: ReturnType<typeof approvalEvidence>) {
      data.records.dispatch.event.data.startedAt = '2026-10-23T10:00:15Z';
    },
  ];
  for (const mutate of failures) {
    const evidence = approvalEvidence();
    mutate(evidence);
    assertRefused(evidence);
  }
}
test('unrelated approval or dispatch records refuse', refuseUnrelatedOriginalRecords);
