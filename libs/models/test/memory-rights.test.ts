import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Binding } from '@opencrane/authz';
import { grantStream } from '@opencrane/authz';
import { createEventStore, type EventStore, type StoredEvent } from '@opencrane/event-store';
import { natsFixture } from '@opencrane/event-store/testing';
import { emptyToolPolicy, memoryScopeId } from '@opencrane/projections';
import { memoryRights } from '../src/memory-context.ts';
import { parseMcpCall, parseMemoryRequest } from '../src/mcp.ts';
import { data } from '@opencrane/events';
import { randomUUID } from 'node:crypto';
import { decisionAuthorityFence, currentAuthority } from '../src/authority.ts';
import { decisionActivity } from '../src/decision-activity.ts';
import { mcpPolicy } from '../src/mcp.ts';
import { personalMemoryCatalogue } from '@opencrane/events/memory-recall';

async function authorityModule() {
  const actual = await vi.importActual<typeof import('../src/authority.ts')>('../src/authority.ts');
  return { ...actual, decisionAuthorityFence: vi.fn(), currentAuthority: vi.fn() };
}
async function activityModule() {
  const actual = await vi.importActual<typeof import('../src/decision-activity.ts')>(
    '../src/decision-activity.ts');
  return { ...actual, decisionActivity: vi.fn() };
}
async function mcpModule() {
  const actual = await vi.importActual<typeof import('../src/mcp.ts')>('../src/mcp.ts');
  return { ...actual, mcpPolicy: vi.fn() };
}
vi.mock('../src/authority.ts', authorityModule);
vi.mock('../src/decision-activity.ts', activityModule);
vi.mock('../src/mcp.ts', mcpModule);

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
  storeId: 'test-store', authorizationModelId: 'test-model' };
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

function row(subject: string, type: string, data: object, sequence = 1, silo = 'test') {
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
  const policy: Awaited<ReturnType<typeof mcpPolicy>> = { outcome: 'allow',
    reason: 'policy_allow', schemaDigest: 'a'.repeat(64), review: undefined,
    destination: 'test', serverKind: 'hosted', waitLimited: false, expectedApproval: undefined,
    policy: emptyToolPolicy(), revision: undefined, name: 'recall', args: policyArgs };
  vi.mocked(mcpPolicy).mockResolvedValue(policy);
}
beforeEach(prepare);

async function allowed() {
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .resolves.toMatchObject({ scope: { scopeId, ownerId: 'alice' } });
}
it('accepts matching saved access records', allowed);

async function refusesExpiredRememberPolicy() {
  const now = Date.now();
  const dates = vi.spyOn(Date, 'now').mockReturnValue(now);
  try {
    const policy = await mcpPolicy(store, 'test', 'memory', 'server',
      parseMcpCall(JSON.stringify(body)), headers);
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
    vi.mocked(mcpPolicy).mockClear();
    const rights = await memoryRights(store, binding, claims, write,
      performance.now() + 2000);
    dates.mockReturnValue(now + 100);
    await expect(rights.confirm()).rejects.toThrow('MCP context unavailable');
    expect(mcpPolicy).toHaveBeenCalledTimes(1);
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
    saved.event.data = { ...data(saved.event), [field]: value };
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
    saved.event.data = { ...data(saved.event), [field]: 'other' };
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
    const fields = data(saved.event);
    return saved.event.subject === grantStream(resourceType, resourceId)
      && fields['granteeKind'] === 'assistant';
  }
  const index = rows.findIndex(matchesAssistantGrant);
  const saved = rows[index]!;
  if (change === 'missing') {
    rows.splice(index, 1);
  } else if (change === 'revoked') {
    const revocation = { ...data(saved.event), revokedBy: 'alice' };
    rows.push(row(saved.event.subject, 'grant.revoked', revocation, 2));
  } else if (change === 'silo') {
    saved.event.silo = 'other';
  } else if (change === 'sequence') {
    saved.sequence = 11;
  } else {
    saved.event.data = { ...data(saved.event), [change]: 'other' };
  }
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow(grantRefusal(change));
}
it.each(assistantGrantCases)(
  'requires the assistant grant independently: $resourceType $change', refusesAssistantGrant);

const startChanges = ['requesterId', 'conversationId'];
async function refusesStart(field: string) {
  const start = activity.computer.firstStart!.event;
  start.data = { ...data(start), [field]: 'other' };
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
  const fields = data(start.event);
  Object.assign(fields, { executionMode: mode });
  start.event.data = fields;
  await expect(memoryRights(store, binding, claims, parsed, performance.now() + 2000))
    .rejects.toThrow('Memory execution mode refused');
}
it.each(refusedExecutionModes)('refuses memory without a saved restricted mode (%s)',
  refusesUnsavedRestrictedMode);
