/** @file Exercise tool selection, turn size limits and retries across Server and Computer. */
import { assert, expect, it, vi } from 'vitest';

import { sha256Hex } from '@opencrane/events-digest';
import { envelope } from '@opencrane/event-store/model-event';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { fileUploadedDataSchema } from '@opencrane/events/file-events';
import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';
import type { ToolSubject, TurnToolServerState } from '@opencrane/tools-offers/types';
import { mayOfferTurnTools, toolsForMessage, type TurnDelivery }
  from '@opencrane/conversations/tool-delivery';
import { turnMessage } from '@opencrane/conversations/bridge-input';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import { agentSessionData } from '@opencrane/conversations-turns/agent-session';
import { parseComputerTurn } from '../../../../../computer/test/support/sessions/turn-parser.ts';

const ToolChoice = {
  Allow: 'allow',
  Ask: 'ask',
  Block: 'block',
} as const;
const Principal = {
  Person: 'person',
  Assistant: 'assistant',
} as const;
const Account = {
  None: 'none',
  Personal: 'personal',
} as const;
const DeniedServer = {
  Revoked: 'revoked',
  Assistant: 'assistant-denied',
  Person: 'person-denied',
} as const;
const objectSchema = 'object';
const toolDefinition = JSON.stringify({ name: 'read', inputSchema: { type: objectSchema } });
const requester = 'alice';
const messageLimitBytes = 120 * 1024;
const socketLimitBytes = 128 * 1024;
const serverLimit = 20;

function canUse()
{
  return Promise.resolve(true);
}

function serverRow(serverId: string)
{
  return { serverId };
}

function excessServers()
{
  const rows: ReturnType<typeof serverRow>[] = [];
  for (let index = 0; index <= serverLimit; index += 1) {
    rows.push(serverRow(`server-${index}`));
  }
  return rows;
}

function serverState(serverId: string, overrides: Partial<TurnToolServerState> = {})
{
  return {
    serverId,
    connectionId: 'connection',
    published: true,
    accountMode: Account.None,
    serverInfo: { name: 'Reviewed server', version: '1' },
    discoveryTools: [{ name: 'read', revision: 'a'.repeat(64), definition: toolDefinition }],
    policyTools: [{ name: 'read', revision: 'a'.repeat(64), reviewed: true,
      costCents: 0, mode: ToolChoice.Allow }],
    ...overrides,
  };
}

async function offersReviewedServers()
{
  const states = new Map([
    ['allow', serverState('allow')],
    ['memory', serverState('memory')],
    ['ask', serverState('ask', { policyTools: [{ name: 'read', revision: 'a'.repeat(64),
      reviewed: true, costCents: 0, mode: ToolChoice.Ask }] })],
    ['block', serverState('block', { policyTools: [{ name: 'read', revision: 'a'.repeat(64),
      reviewed: true, costCents: 0, mode: ToolChoice.Block }] })],
    ['unreviewed', serverState('unreviewed', { policyTools: [{ name: 'read',
      revision: 'a'.repeat(64), reviewed: false, costCents: 0, mode: ToolChoice.Allow }] })],
    ['no-cost', serverState('no-cost', { policyTools: [{ name: 'read',
      revision: 'a'.repeat(64), reviewed: true, mode: ToolChoice.Allow }] })],
    ['revision-changed', serverState('revision-changed', { policyTools: [{ name: 'read',
      revision: 'b'.repeat(64), reviewed: true, costCents: 0, mode: ToolChoice.Allow }] })],
    ['credentials', serverState('credentials', { accountMode: Account.Personal })],
    ['unpublished', serverState('unpublished', { published: false })],
  ]);
  for (const denied of Object.values(DeniedServer)) {
    states.set(denied, serverState(denied));
  }
  function grant(serverId: string, kind: ToolSubject)
  {
    if (serverId === DeniedServer.Revoked)
      return Promise.resolve(false);
    if (serverId === DeniedServer.Person && kind === Principal.Person)
      return Promise.resolve(false);
    if (serverId === DeniedServer.Assistant && kind === Principal.Assistant)
      return Promise.resolve(false);
    return Promise.resolve(true);
  }
  function readServer(serverId: string)
  {
    return Promise.resolve(states.get(serverId));
  }
  const checkGrant = vi.fn(grant);
  const rows = Array.from(states.keys(), serverRow);

  const tools = await buildTurnTools({
    rows,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 100,
    readServer,
    canUse: checkGrant,
  });

  assert.lengthOf(tools, 1);
  const offered = expect(tools[0]);
  offered.toMatchObject({
    key: 'oc_4100837357',
    serverId: 'allow',
    connectionId: 'connection',
    serverInfo: { name: 'Reviewed server', version: '1' },
    definitions: [toolDefinition], modes: { read: 'allow' as const },
  });
  const wire = JSON.stringify(tools);
  assert.notInclude(wire, 'discoverResult');
  assert.notInclude(wire, 'review text');
  const checks = expect(checkGrant);
  checks.toHaveBeenCalledWith('allow', 'person', 'person');
  checks.toHaveBeenCalledWith('allow', 'assistant', 'assistant');
}
it('offers only reviewed, zero-cost Allow tools on published credential-free servers',
  offersReviewedServers);

async function limitsPersonalSelection()
{
  const state = serverState('personal', { accountMode: Account.Personal });
  function readServer()
  {
    return Promise.resolve(state);
  }
  function readSelection(requesterId: string, serverId: string)
  {
    if (requesterId !== requester || serverId !== state.serverId)
      return Promise.resolve(undefined);
    const account = {
      profileId: 'alice-profile', profileRevision: 2, selectionRevision: 1, generation: 1,
    };
    return Promise.resolve(account);
  }
  const input = {
    rows: [{ serverId: state.serverId }], requesterId: requester, assistantId: 'assistant',
    baseMessageBytes: 100, readServer, canUse, readSelection,
  };
  const alice = await buildTurnTools(input);
  const bob = await buildTurnTools({ ...input, requesterId: 'bob' });

  assert.lengthOf(alice, 1);
  const frame = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Use a tool', token: 'signed-turn', expiresAt: Date.now() + 60_000,
    tools: alice };
  const received = parseComputerTurn(frame);
  assert.deepEqual(received.tools, alice);
  const fields = Object.keys(alice[0]!);
  assert.sameMembers(fields, [
    'key', 'serverId', 'connectionId', 'serverInfo', 'definitions', 'modes',
  ]);
  assert.deepEqual(bob, []);
}
it('offers a personal server only for the requester with a verified explicit choice',
  limitsPersonalSelection);

async function offerDefinition(definition: string)
{
  const candidate = serverState('sample');
  const read = candidate.discoveryTools[0]!;
  read.definition = definition;
  function readServer()
  {
    return Promise.resolve(candidate);
  }
  const input = {
    rows: [{ serverId: candidate.serverId }],
    requesterId: 'alice',
    assistantId: 'helper',
    baseMessageBytes: 100,
    readServer,
    canUse,
  };
  return buildTurnTools(input);
}

async function omitInvalidDefinition()
{
  const incomplete = '{"name":"read","inputSchema":';
  const offered = await offerDefinition(incomplete);
  const result = expect(offered);
  result.toEqual([]);
}

it('omits an otherwise reviewed tool when its JSON is incomplete', omitInvalidDefinition);

async function preserveDefinitionText()
{
  const levels = 6_000;
  const deepValue = '['.repeat(levels) + '1e999' + ']'.repeat(levels);
  const definition = '{"name":"read","inputSchema":{"__proto__":' + deepValue + '}}';
  const offered = await offerDefinition(definition);
  const result = expect(offered);
  result.toHaveLength(1);
  const received = expect(offered[0]?.definitions);
  received.toEqual([definition]);
}

it('keeps the original spelling of deep, valid JSON in the reviewed tool', preserveDefinitionText);

async function skipsOversizedDefinitions()
{
  const rows = [{ serverId: 'first' }, { serverId: 'second' }];
  const first = serverState('first', {
    discoveryTools: [{ name: 'read', revision: 'a'.repeat(64),
      definition: JSON.stringify({ name: 'read', description: 'x'.repeat(200) }) }],
  });
  const second = serverState('second');
  function readServer(serverId: string)
  {
    return Promise.resolve(serverId === first.serverId ? first : second);
  }

  const tools = await buildTurnTools({
    rows,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: messageLimitBytes - 100,
    readServer,
    canUse,
  });

  assert.lengthOf(tools, 0);
}
it('drops whole servers when their definitions exceed the message budget',
  skipsOversizedDefinitions);

async function usesStableKey()
{
  function readServer()
  {
    return Promise.resolve(serverState('stable-server'));
  }
  const input = {
    rows: [{ serverId: 'stable-server' }],
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 100,
    readServer,
    canUse,
  };

  const first = await buildTurnTools(input);
  const second = await buildTurnTools(input);

  assert.strictEqual(first[0]?.key, second[0]?.key);
}
it('uses a stable short key for the same server id',
  usesStableKey);

function readLargeServer(serverId: string)
{
  const definition = JSON.stringify({ name: 'read', description: 'x'.repeat(1_300) });
  const discoveryTools = [{ name: 'read', revision: 'a'.repeat(64), definition }];
  return Promise.resolve(serverState(serverId, { discoveryTools }));
}

const TurnExample = {
  Author: 'human',
  Content: 'text',
  Session: 'agent_session',
  Assistant: 'personal',
} as const;

async function fitsAttachedFiles()
{
  const uploadRows: StoredEvent[] = [];
  const uploads: ReturnType<typeof fileUploadedDataSchema.parse>[] = [];
  for (let index = 0; index < 100; index += 1) {
    const event = envelope('test', 'conversation-chat', 'file.uploaded', {
      conversationId: 'chat', fileId: `file-${index}`, uploadedBy: 'person',
      name: 'a'.repeat(120), size: 1, sha256: 'a'.repeat(64), mime: 'text/plain',
      objectKey: `chat/file-${index}`,
    });
    const row: StoredEvent = { sequence: index + 1, event };
    uploadRows.push(row);
    uploads.push(fileUploadedDataSchema.parse(event.data));
  }
  const messageEvent = envelope('test', 'conversation-chat', 'message.posted', {
    conversationId: 'chat', authorId: 'person', authorKind: TurnExample.Author,
    utterance: '界'.repeat(32_000), contentType: TurnExample.Content,
  });
  const message: StoredEvent = { sequence: 101, event: messageEvent };
  const rows = uploadRows;
  const conversationDetails = agentSessionData({
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'person',
    mode: TurnExample.Session,
  });
  const conversation: AgentSession = {
    ...conversationDetails,
    conversationId: 'chat',
    createdAt: new Date().toISOString(),
    assistantKind: TurnExample.Assistant,
  };
  const turn = turnMessage(conversation, rows, uploads, message, 'memory_free');
  assert.lengthOf(turn.attachments, 100);
  const messageData = messagePostedDataSchema.parse(messageEvent.data);
  const boundEvent = { ...messageEvent,
    data: { ...messageData, attachmentIds: ['file-1'] } };
  const boundMessage: StoredEvent = { sequence: 101, event: boundEvent };
  const boundTurn = turnMessage(conversation, rows, uploads,
    boundMessage, 'memory_free');
  assert.lengthOf(boundTurn.attachments, 1);
  assert.strictEqual(boundTurn.attachments[0]?.fileId, 'file-1');
  const baseMessageBytes = Buffer.byteLength(JSON.stringify(turn), 'utf8');
  const tools = await buildTurnTools({
    rows: excessServers(),
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes,
    readServer: readLargeServer,
    canUse,
  });
  const fullTurn = { ...turn, tools };
  const fullTurnBytes = Buffer.byteLength(JSON.stringify(fullTurn), 'utf8');

  assert.isAbove(tools.length, 0);
  assert.isBelow(tools.length, serverLimit);
  assert.isBelow(fullTurnBytes, messageLimitBytes);
  assert.isBelow(fullTurnBytes, socketLimitBytes);

  const nextServerId = `server-${tools.length}`;
  const nextServer = await readLargeServer(nextServerId);
  const hash = sha256Hex(nextServerId);
  const nextKey = `oc_${hash.slice(0, 10)}`;
  const nextEntry = {
    key: nextKey,
    serverId: nextServerId,
    connectionId: nextServer.connectionId,
    serverInfo: nextServer.serverInfo,
    definitions: [nextServer.discoveryTools[0]!.definition],
  };
  const oversized = { ...turn, tools: [...tools, nextEntry] };
  const oversizedBytes = Buffer.byteLength(JSON.stringify(oversized), 'utf8');
  assert.isAbove(oversizedBytes, messageLimitBytes);
}
it('fits the largest ordinary turn and attachments below the socket limit',
  fitsAttachedFiles);

async function reusesToolList()
{
  const sentTurns = new Map<string, TurnDelivery>();
  function offerRead()
  {
    const server = {
      key: 'oc_4100837357', serverId: 'allow', connectionId: 'connection',
      definitions: [toolDefinition], modes: { read: ToolChoice.Allow },
    };
    return Promise.resolve([server]);
  }
  const build = vi.fn(offerRead);

  const first = await toolsForMessage(sentTurns, 'conversation', 'message', build);
  const retry = await toolsForMessage(sentTurns, 'conversation', 'message', build);

  assert.strictEqual(retry, first);
  assert.lengthOf(build.mock.calls, 1);
}
it('keeps the first tool list for a message when a waiting turn is retried',
  reusesToolList);

function offersPersonalTurnTools()
{
  assert.isTrue(mayOfferTurnTools('personal', 'memory_free', true));
  assert.isFalse(mayOfferTurnTools('team', 'restricted', true));
  assert.isFalse(mayOfferTurnTools('team', 'memory_free', true));
  assert.isTrue(mayOfferTurnTools('personal', 'restricted', true));
  assert.isFalse(mayOfferTurnTools('personal', 'memory_free', false));
}
it('offers tools to bound personal turns with or without Memory', offersPersonalTurnTools);

async function limitsServers()
{
  const rows = excessServers();
  function readServer(serverId: string)
  {
    return Promise.resolve(serverState(serverId));
  }

  const tools = await buildTurnTools({
    rows,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 100,
    readServer,
    canUse,
  });

  assert.lengthOf(tools, serverLimit);
}
it('offers no more than 20 eligible servers',
  limitsServers);

async function omitsInvalidServers()
{
  const invalidConnection = serverState('bad-connection', { connectionId: 'conn:1' });
  const longInfo = serverState('long-info', {
    serverInfo: { name: 'x'.repeat(201), version: '1' },
  });
  const longDefinition = serverState('long-definition', {
    discoveryTools: [{ name: 'read', revision: 'a'.repeat(64), definition: 'x'.repeat(32_769) }],
  });
  const valid = serverState('valid');
  const candidates = [
    valid, serverState('bad:id'), invalidConnection, longInfo, longDefinition, valid,
  ];
  const states = new Map<string, TurnToolServerState>();
  const rows: ReturnType<typeof serverRow>[] = [];
  for (const candidate of candidates) {
    states.set(candidate.serverId, candidate);
    rows.push(serverRow(candidate.serverId));
  }
  function readServer(serverId: string)
  {
    return Promise.resolve(states.get(serverId));
  }
  const tools = await buildTurnTools({
    rows,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 100,
    readServer,
    canUse,
  });
  assert.lengthOf(tools, 1);
  assert.strictEqual(tools[0]?.serverId, 'valid');
}
it('leaves out entries the computer would refuse and repeated server keys',
  omitsInvalidServers);

const ReviewAction = {
  Save: 'Save',
  Read: 'Read',
} as const;

async function offersReviewedAsk()
{
  const state = serverState('ask', { policyTools: [{ name: 'read', revision: 'a'.repeat(64),
    reviewed: true, costCents: 0, mode: ToolChoice.Ask }] });
  const input = { rows: [{ serverId: 'ask' }], requesterId: 'person', assistantId: 'assistant',
    baseMessageBytes: 100, readServer, canUse, approvalWaiting: true };
  function readServer()
  {
    return Promise.resolve(state);
  }
  assert.deepEqual(await buildTurnTools(input), []);
  Object.assign(state.discoveryTools[0]!, { review: { action: ReviewAction.Save } });
  const offered = await buildTurnTools(input);
  assert.lengthOf(offered, 1);
  assert.strictEqual(offered[0]?.modes['read'], 'ask');
}
it('offers Ask only when discovery includes its review', offersReviewedAsk);

async function refusesAskWithoutSupport()
{
  const state = serverState('ask', {
    discoveryTools: [{ name: 'read', revision: 'a'.repeat(64), definition: toolDefinition,
      review: { action: ReviewAction.Read } }],
    policyTools: [{ name: 'read', revision: 'a'.repeat(64), reviewed: true,
      costCents: 0, mode: ToolChoice.Ask }],
  });
  function readServer()
  {
    return Promise.resolve(state);
  }
  const input = { rows: [{ serverId: 'ask' }], requesterId: 'person', assistantId: 'assistant',
    baseMessageBytes: 100, readServer, canUse };
  assert.deepEqual(await buildTurnTools(input), []);
}
it('never offers Ask to a computer without approval support', refusesAskWithoutSupport);
