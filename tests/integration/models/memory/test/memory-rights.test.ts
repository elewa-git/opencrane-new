import { assert, afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { memoryPreparation } from '@opencrane/tools-dispatch/memory';
import type { Binding } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { prepareMemoryReceipts } from '@opencrane/models-decisions-memory/preparation';
import { prepareMemoryDecision } from '@opencrane/models-decisions-memory/request';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { createEventStore, type EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { emptyToolPolicy } from '@opencrane/projections-tools-policy';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { parseMcpCall } from '@opencrane/protocol-tools-requests/call';
import { memoryReadPermission, parseMemoryRequest, savedMemoryPolicy } from '@opencrane/tools-mcp-policy';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { decisionAuthorityFence, currentAuthority } from '@opencrane/authz-checks/authority';
import { decisionActivity } from '@opencrane/models-decisions-activity';
import { personalMemoryCatalogue } from '@opencrane/events-memory-catalogue';

async function authorityModule() {
  const actual = await vi.importActual<typeof import('@opencrane/authz-checks/authority')>('@opencrane/authz-checks/authority');
  return { ...actual, decisionAuthorityFence: vi.fn(), currentAuthority: vi.fn() };
}
async function activityModule() {
  const actual = await vi.importActual<typeof import('@opencrane/models-decisions-activity')>(
    '@opencrane/models-decisions-activity');
  return { ...actual, decisionActivity: vi.fn() };
}
async function mcpModule() {
  const actual = await vi.importActual<typeof import('@opencrane/tools-mcp-policy')>('@opencrane/tools-mcp-policy');
  return { ...actual, savedMemoryPolicy: vi.fn() };
}
vi.mock('@opencrane/authz-checks/authority', authorityModule);
vi.mock('@opencrane/models-decisions-activity', activityModule);
vi.mock('@opencrane/tools-mcp-policy', mcpModule);

// These fixtures start with text fields. Each case then alters only the field under test.
const textFields = z.record(z.string(), z.string());

const scopeId = memoryScopeId('test', 'person', 'alice');
const claims = { silo: 'test', requester: 'alice', assistant: 'assistant', computer: 'computer',
  generation: 1, conversation: 'conversation', turn: 'turn', thread: 'thread' };
const headers = { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call',
  'mcp-name': 'recall' };
const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'recall',
  arguments: { scopeId }, _meta: { threadId: 'thread', callId: 'call',
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {} } } };
const parsed = parseMemoryRequest(JSON.stringify(body), headers);
const binding: Binding = { silo: 'test', apiUrl: 'http://127.0.0.1:1',
  storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV', authorizationModelId: '01ARZ3NDEKTSV4RRFFQ69G5FAW' };
let nats: Awaited<ReturnType<typeof natsFixture>>;
let store: EventStore;
async function prepareStore() {
  nats = await natsFixture();
}
function closeStore() {
  return nats.close();
}
beforeAll(prepareStore);
afterAll(closeStore);
let rows: StoredEvent[];
let activity: Awaited<ReturnType<typeof decisionActivity>>;

function row(subject: string, type: string, data: EventPayload, sequence = 1, silo = 'test') {
  const id = randomUUID();
  const event = { id, commandId: id, silo, subject, type, data,
    source: 'opencrane-server', correlation: {}, time: new Date().toISOString() };
  return { sequence, event };
}
async function* readStream(subject: string, from = 1) {
  for (const saved of rows) {
    if (saved.event.subject === subject && saved.sequence >= from) {
      yield await Promise.resolve(saved);
    }
  }
}
function confirm() {
  return Promise.resolve(false);
}
async function prepare() {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  store = await createEventStore(nats.connection);
  vi.spyOn(store, 'readStream').mockImplementation(readStream);
  rows = [row('assistant-assistant', 'assistant.created', { assistantId: 'assistant',
    kind: 'personal', ownerId: 'alice' })];
  for (const resourceType of ['mcp_server', 'memory_read']) {
    const resourceId = resourceType === 'mcp_server' ? 'memory' : scopeId;
    for (const granteeKind of ['member', 'assistant']) {
      const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
      rows.push(row(grantStream(resourceType, resourceId), 'grant.given',
        { resourceType, resourceId, granteeKind, granteeId, grantedBy: 'alice' }));
    }
  }
  activity = { conversation: [], computer: { sequence: 1, control: undefined,
    lifecycle: row('computer-assistant', 'computer.ready',
      { computerId: 'computer', generation: 1 }),
    firstStart: row('computer-assistant', 'computer.turn_started', {
      requesterId: 'alice', conversationId: 'conversation', threadId: 'thread',
      executionMode: 'restricted' }), firstClose: undefined },
    managedCallsEnabled: false, confirm };
  const fresh = Object.assign(confirm, { head: 10, deadline: performance.now() + 2000,
    include: vi.fn() });
  vi.mocked(decisionAuthorityFence).mockResolvedValue(fresh);
  vi.mocked(currentAuthority).mockResolvedValue('test-authority');
  vi.mocked(decisionActivity).mockResolvedValue(activity);
  const policyArgs = parseMcpCall(JSON.stringify(body)).args;
  const policy: Awaited<ReturnType<typeof savedMemoryPolicy>> = { outcome: 'allow',
    reason: 'policy_allow', schemaDigest: 'a'.repeat(64), review: undefined,
    destination: 'test', serverKind: 'hosted', waitLimited: false, expectedApproval: undefined,
    policy: emptyToolPolicy(), revision: undefined, name: 'recall', args: policyArgs };
  const savedPolicy = vi.mocked(savedMemoryPolicy);
  savedPolicy.mockClear();
  savedPolicy.mockResolvedValue(policy);
}
beforeEach(prepare);

async function allowed() {
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .resolves.toMatchObject({ scope: { scopeId, ownerId: 'alice' } });
}
it('accepts matching saved access records', allowed);

async function allowsLocalRead()
{
  const scope = { scopeId };
  const permission = memoryReadPermission(claims.thread, scope);
  const deadline = performance.now() + 2_000;
  const rights = await memoryRights(store, binding, claims, permission, deadline);
  const savedScope = expect(rights.scope);
  const expected = { scopeId, ownerId: 'alice' };
  savedScope.toMatchObject(expected);
  expect(savedMemoryPolicy).toHaveBeenCalledWith(store, binding.silo, permission, deadline);
}

it('checks the same saved grants for a local read', allowsLocalRead);

async function refusesOtherThread()
{
  const permission = memoryReadPermission('another-thread');
  const deadline = performance.now() + 2_000;
  const access = memoryRights(store, binding, claims, permission, deadline);
  await expect(access).rejects.toThrow('Memory thread refused');
  expect(savedMemoryPolicy).not.toHaveBeenCalled();
}

it('refuses discovery for a different thread before reading policy', refusesOtherThread);

const serverGrant = { resourceType: 'mcp_server', resourceId: 'memory', revokedBy: 'admin' };
const serverSubject = grantStream(serverGrant.resourceType, serverGrant.resourceId);

/** Old revocations without a kind withdraw the matching grant from either identity. */
async function revokesLegacyGrant(granteeId: string)
{
  const revoked = { ...serverGrant, granteeId };
  rows.push(row(serverSubject, 'grant.revoked', revoked, 2));
  const result = memoryRights(store, binding, claims, parsed, performance.now() + 2000);
  await expect(result).rejects.toThrow('Recorded memory grant refused');
}

it.each(['alice', 'assistant'])('checks a legacy revocation for %s', revokesLegacyGrant);

/** Only a missing kind identifies an older revocation. A malformed value is never a match. */
async function ignoresDifferentGrant()
{
  const revoked = { ...serverGrant, granteeId: claims.requester };
  for (const granteeKind of [null, 7, false, ['member'], 'assistant', 'other'])
    rows.push(row(serverSubject, 'grant.revoked', { ...revoked, granteeKind }, 2));
  rows.push(row(serverSubject, 'grant.revoked', { ...revoked, granteeId: ['alice'] }, 3));
  rows.push(row(serverSubject, 'grant.revoked', revoked, 11));
  await allowed();
}

it('keeps an unrelated or later revocation out of the saved grant check', ignoresDifferentGrant);

/** Prepare receipts for both team references while retaining the original evidence bounds. */
async function preparesTeamReceipts()
{
  const auth = memberAuthorisation(binding);
  const applied = vi.spyOn(auth, 'applied').mockResolvedValue(true);
  const owner = { kind: 'team', ownerId: 17 };
  const invalid = { toString: false };
  const skipped = { kind: 'personal', ownerId: invalid, granteeKind: 'member', granteeId: invalid };
  rows.push(row('assistant-assistant', 'assistant.created', skipped, 2));
  const team = { granteeKind: 'team', granteeId: 'sales' };
  const ownerChange = row('team-17', 'team.member_added', { memberId: claims.requester });
  const grantChange = row('team-sales', 'team.member_added', { memberId: claims.requester });
  const unrelated = row('team-other', 'team.member_added', { memberId: claims.requester });
  const text = row('conversation-conversation', 'message.posted', { text: 'private' });
  rows.push(row('assistant-assistant', 'assistant.created', owner, 3));
  rows.push(row(serverSubject, 'grant.given', team, 2));
  rows.push(ownerChange, grantChange, unrelated);
  try
  {
    const deadline = performance.now() + 10_000;
    const hasReceipt = await prepareMemoryReceipts(store, binding, claims, [text], [], [], deadline);
    expect(await hasReceipt(ownerChange.event.id)).toBe(true);
    expect(await hasReceipt(grantChange.event.id)).toBe(true);
    expect(await hasReceipt(unrelated.event.id)).toBe(false);
    expect(await hasReceipt(text.event.id)).toBe(false);
    expect(applied).not.toHaveBeenCalledWith(text.event.id);
    expect(applied).not.toHaveBeenCalledWith(unrelated.event.id);
  }
  finally
  {
    applied.mockRestore();
  }
}

it('prepares the assistant owner and granted team receipts only', preparesTeamReceipts);

/** Fail before any receipt is accepted when a team grant cannot name a team. */
async function refusesUnreadableTeam()
{
  const auth = memberAuthorisation(binding);
  const applied = vi.spyOn(auth, 'applied').mockResolvedValue(true);
  const grant = { granteeKind: 'team', granteeId: { toString: false } };
  rows.push(row(serverSubject, 'grant.given', grant, 2));
  try
  {
    const deadline = performance.now() + 10_000;
    const prepare = prepareMemoryReceipts(store, binding, claims, [], [], [], deadline);
    await expect(prepare).rejects.toThrow(TypeError);
    expect(applied).not.toHaveBeenCalled();
  }
  finally
  {
    applied.mockRestore();
  }
}

it('stops before receipt checks for an unreadable team reference', refusesUnreadableTeam);

async function refusesExpiredRememberPolicy() {
  const now = Date.now();
  const dates = vi.spyOn(Date, 'now').mockReturnValue(now);
  try {
    const policy = await savedMemoryPolicy(store, 'test', parsed, performance.now() + 2_000);
    policy.policy = { ...policy.policy, published: true, catalogue: personalMemoryCatalogue(),
      checkedAt: new Date(now - 1000).toISOString(), expiresAt: new Date(now + 100).toISOString() };
    for (const granteeKind of ['member', 'assistant']) {
      const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
      const grant = { resourceType: 'memory_write', resourceId: scopeId, granteeKind,
        granteeId, grantedBy: 'alice' };
      rows.push(row(grantStream('memory_write', scopeId), 'grant.given', grant));
    }
    const argumentsValue = { scopeId, commandId: 'expiry', text: 'A personal fact.',
      kind: 'fact', pinned: false, expiresAt: null, sources: [], dependsOn: [],
      recallProof: 'proof' };
    const request = { ...body, params: { ...body.params, name: 'remember',
      arguments: argumentsValue } };
    const writeHeaders = { ...headers, 'mcp-name': 'remember' };
    const write = parseMemoryRequest(JSON.stringify(request), writeHeaders);
    const savedPolicy = vi.mocked(savedMemoryPolicy);
    savedPolicy.mockClear();
    const rights = await memoryRights(store, binding, claims, write,
      performance.now() + 2000);
    dates.mockReturnValue(now + 100);
    await expect(rights.confirm()).rejects.toThrow('MCP context unavailable');
    expect(savedMemoryPolicy).toHaveBeenCalledTimes(1);
  } finally {
    dates.mockRestore();
  }
}
it('refuses a cached Remember policy at its original catalogue expiry', refusesExpiredRememberPolicy);
const assistantChanges = [
  { field: 'silo', value: 'other', message: 'Stream silo mismatch' },
  { field: 'assistantId', value: 'other', message: 'Memory assistant refused' },
  { field: 'ownerId', value: 'bob', message: 'Memory assistant audience refused' },
  { field: 'sequence', value: 11, message: 'Memory assistant refused' },
];
async function refusesAssistant({ field, value, message }: typeof assistantChanges[number]) {
  const saved = rows[0]!;
  if (field === 'silo') {
    saved.event.silo = String(value);
  } else if (field === 'sequence') {
    saved.sequence = Number(value);
  } else {
    saved.event.data = { ...textFields.parse(saved.event.data), [field]: value };
  }
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow(message);
}
it.each(assistantChanges)('checks the assistant record independently: $field', refusesAssistant);

function grantRefusal(change: string) {
  if (change === 'silo') {
    return 'Stream silo mismatch';
  }
  return 'Recorded memory grant refused';
}

const grantChanges = ['silo', 'resourceType', 'resourceId', 'sequence'];
async function refusesGrant(field: string) {
  const saved = rows[3]!;
  if (field === 'silo') {
    saved.event.silo = 'other';
  } else if (field === 'sequence') {
    saved.sequence = 11;
  } else {
    saved.event.data = { ...textFields.parse(saved.event.data), [field]: 'other' };
  }
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow(grantRefusal(field));
}
it.each(grantChanges)('checks the grant record independently: %s', refusesGrant);

const assistantGrantChanges = ['missing', 'revoked', 'resourceType', 'resourceId',
  'granteeId', 'silo', 'sequence'] as const;
type AssistantGrantCase = {
  resourceType: string;
  change: typeof assistantGrantChanges[number];
};
const assistantGrantCases: AssistantGrantCase[] = [];
for (const resourceType of ['mcp_server', 'memory_read']) {
  for (const change of assistantGrantChanges) {
    assistantGrantCases.push({ resourceType, change });
  }
}
async function refusesAssistantGrant({ resourceType, change }: AssistantGrantCase) {
  const resourceId = resourceType === 'mcp_server' ? 'memory' : scopeId;
  function matchesAssistantGrant(saved: StoredEvent) {
    const fields = textFields.parse(saved.event.data);
    return saved.event.subject === grantStream(resourceType, resourceId)
      && fields['granteeKind'] === 'assistant';
  }
  const index = rows.findIndex(matchesAssistantGrant);
  const saved = rows[index]!;
  if (change === 'missing') {
    rows.splice(index, 1);
  } else if (change === 'revoked') {
    const revocation = { ...textFields.parse(saved.event.data), revokedBy: 'alice' };
    rows.push(row(saved.event.subject, 'grant.revoked', revocation, 2));
  } else if (change === 'silo') {
    saved.event.silo = 'other';
  } else if (change === 'sequence') {
    saved.sequence = 11;
  } else {
    saved.event.data = { ...textFields.parse(saved.event.data), [change]: 'other' };
  }
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow(grantRefusal(change));
}
it.each(assistantGrantCases)(
  'requires the assistant grant independently: $resourceType $change', refusesAssistantGrant);

const startChanges = ['requesterId', 'conversationId'];
async function refusesStart(field: string) {
  const start = activity.computer.firstStart!.event;
  start.data = { ...textFields.parse(start.data), [field]: 'other' };
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow('Memory turn refused');
}
it.each(startChanges)('checks the recorded turn independently: %s', refusesStart);
async function sharedWrite() {
  const selectedId = memoryScopeId('test', 'assistant_notes', 'assistant');
  for (const granteeKind of ['member', 'assistant']) {
    const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
    rows.push(row(grantStream('memory_write', selectedId), 'grant.given', {
      resourceType: 'memory_write', resourceId: selectedId, granteeKind, granteeId }));
  }
  const argumentsValue = { scopeId: selectedId, commandId: 'shared', text: 'Shared fact',
    kind: 'fact', pinned: false, expiresAt: null, sources: [],
    dependsOn: [{ scopeId: selectedId, memoryId: 'fact', revision: 1 }], recallProof: 'proof' };
  const request = { ...body, params: { ...body.params, name: 'remember', arguments: argumentsValue } };
  const writeHeaders = { ...headers, 'mcp-name': 'remember' };
  const write = parseMemoryRequest(JSON.stringify(request), writeHeaders);
  await expect(memoryRights(store, binding, claims, write, performance.now() + 2000))
    .rejects.toThrow('agent_person_scope_only');
}
it('refuses assistant notes independently of proof and command checks', sharedWrite);

async function closed() {
  activity.conversation.push(row('conversation-conversation', 'conversation.closed', {}));
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow('Memory turn ended');
}
it('refuses a closed conversation with a live computer turn', closed);

async function refusesMemoryDuringControl() {
  activity.computer.control = { phase: 'unverified', position: 2 };
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow('Computer control is pending');
}
it('refuses memory calls while the computer has pending control', refusesMemoryDuringControl);

const refusedExecutionModes = [undefined, 'memory_free', 'unexpected'] as const;
async function refusesUnsavedRestrictedMode(mode: typeof refusedExecutionModes[number]) {
  const start = activity.computer.firstStart;
  if (!start) throw new Error('Missing test turn');
  const fields = textFields.parse(start.event.data);
  Object.assign(fields, { executionMode: mode });
  start.event.data = fields;
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow('Memory execution mode refused');
}
it.each(refusedExecutionModes)('refuses memory without a saved restricted mode (%s)',
  refusesUnsavedRestrictedMode);

/** Refuse a denied preparation before touching its body. Validate a success before loading rights. */
async function checksPreparationReply()
{
  const denied = new Response('not JSON', { status: 403 });
  const saved = { preparationId: randomUUID(), inputGeneration: 'generation', extra: true };
  const malformed = new Response(JSON.stringify(saved));
  const fetch = vi.spyOn(globalThis, 'fetch');
  fetch.mockResolvedValueOnce(denied);
  fetch.mockResolvedValueOnce(malformed);
  const requestId = randomUUID();
  const route = {
    serverId: 'memory', connectionId: 'server', generation: 'generation', upstream: 'localhost:1',
  };
  function sign()
  {
    return Promise.resolve('test-preparation');
  }
  const memoryContext = vi.fn(sign);
  const preparationRoute = memoryPreparation([route]);
  const identity = { memory: { memoryContext } };
  const services = { preparationRoute, identity };
  const request = JSON.stringify(body);
  function prepareForRoute(memoryRoute: boolean)
  {
    const input = { memoryRoute, raw: request, headers, requestId };
    return prepareMemoryDecision(store, binding, claims, input, services);
  }
  try
  {
    await expect(prepareForRoute(false)).resolves.toEqual({ preparation: undefined, reads: undefined });
    expect(memoryContext).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await expect(prepareForRoute(true)).rejects.toThrow('Memory preparation refused');
    expect(denied.bodyUsed).toBe(false);
    await expect(prepareForRoute(true)).rejects.toThrow(z.ZodError);
    expect(malformed.bodyUsed).toBe(true);
    const expected = {
      ...claims, requestId, preparing: true, operation: 'recall', contentAccess: 'private',
      callId: 'call', bodyDigest: parsed.bodyDigest, contextPosition: 0, scopes: [scopeId],
      dispatch: {
        permitDigest: '0'.repeat(64), backendGeneration: route.generation,
        schemaDigest: '0'.repeat(64), policyRevision: 0,
      },
    };
    expect(memoryContext).toHaveBeenCalledTimes(2);
    expect(memoryContext).toHaveBeenCalledWith(expected, expect.any(Number));
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [destination, sent] of fetch.mock.calls)
    {
      assert.equal(destination, 'http://localhost:1/mcp/memory/server/prepare');
      assert.equal(sent?.method, 'POST');
      assert.equal(sent?.redirect, 'error');
      assert.equal(sent?.body, request);
      const expectedHeaders = {
        'content-type': 'application/json', 'mcp-method': 'tools/call',
        'mcp-name': 'recall', 'mcp-protocol-version': headers['mcp-protocol-version'],
        'x-memory-context': 'test-preparation',
      };
      assert.deepEqual(sent?.headers, expectedHeaders);
    }
    expect(decisionActivity).not.toHaveBeenCalled();
  }
  finally
  {
    fetch.mockRestore();
  }
}

it('checks Memory preparation status and shape before reading the turn', checksPreparationReply);

/** Reach the receipt and permission checks with a single fact loaded for this turn. */
function conversationWithLoadedMemory()
{
  const prepared: MemoryContextRecord = {
    conversationId: claims.conversation, turnId: claims.turn, requesterId: claims.requester,
    assistantId: claims.assistant, computerId: claims.computer, generation: claims.generation,
    threadId: claims.thread, inputGeneration: 'input', projectionGeneration: 'projection',
    action: 'prepared', delivery: null, callDigest: null, dispatchDigest: null, additions: [],
    scopePositions: [], byteCount: 0, hasOmissions: false, reason: 'none',
  };
  const loaded: MemoryContextRecord = {
    ...prepared, action: 'loaded', delivery: 'initial', byteCount: 20,
    additions: [{ scopeId, memoryId: 'fact', revision: 1 }],
    scopePositions: [{ scopeId, position: 0 }],
  };
  const subject = 'conversation-' + claims.conversation;
  const type = 'agent.memory_context_recorded';
  return [row(subject, type, prepared), row(subject, type, loaded, 2)];
}

const failures = [
  { reason: 'loss of membership', cause: new MemberAccessRefused() },
  { reason: 'an unavailable permission service', cause: new Error('unavailable') },
  { reason: 'a failure outside the Error hierarchy', cause: { offline: true } },
];

/** Distinguish a confirmed removal from a temporary failure and keep the real cause private. */
async function checkLoadedRefusal(
  operation: Promise<Awaited<ReturnType<typeof prepareLoadedMemory>> | void>,
  failure: (typeof failures)[number],
)
{
  try
  {
    await operation;
  }
  catch (error)
  {
    if (failure.cause instanceof MemberAccessRefused)
      expect(error).toBe(failure.cause);
    else
    {
      if (!(error instanceof LoadedMemoryRefused))
        throw error;
      expect(error.message).toBe('memory_context_unavailable');
      expect(error.cause).toBe(failure.cause);
    }
    return;
  }
  throw new Error('Expected a refusal before dispatch');
}

/** Exercise the same failure before and after the short access check starts. */
async function refusesLoadedMemory(failure: (typeof failures)[number])
{
  const conversation = conversationWithLoadedMemory();
  const auth = memberAuthorisation(binding);
  const applied = vi.spyOn(auth, 'applied').mockResolvedValue(true);
  try
  {
    applied.mockRejectedValueOnce(failure.cause);
    const deadline = performance.now() + 10_000;
    const unavailable = prepareLoadedMemory(store, binding, claims, conversation, deadline);
    await checkLoadedRefusal(unavailable, failure);
    expect(currentAuthority).not.toHaveBeenCalled();
    const prepared = await prepareLoadedMemory(store, binding, claims, conversation, deadline);
    expect(prepared.loaded).toBe(true);
    vi.mocked(currentAuthority).mockRejectedValueOnce(failure.cause);
    const fresh = await authorityFence(store, store.clock.now());
    await checkLoadedRefusal(prepared.confirm(fresh), failure);
    expect(currentAuthority).toHaveBeenCalledTimes(1);
  }
  finally
  {
    applied.mockRestore();
  }
}

it.each(failures)('preserves $reason while preparing and checking loaded memory', refusesLoadedMemory);
