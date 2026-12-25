import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { envelope } from '@opencrane/event-store/model-event';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { fileUploadedDataSchema } from '@opencrane/events/file-events';
import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';
import type { TurnToolServerState } from '@opencrane/tools-offers/types';
import { mayOfferTurnTools, toolsForMessage, type TurnDelivery }
  from '@opencrane/conversations/tool-delivery';
import { turnMessage } from '@opencrane/conversations/bridge-input';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import { agentSessionData } from '@opencrane/conversations-turns/agent-session';
import { parseComputerTurn } from '../../../../../computer/test/support/sessions/turn-parser.ts';

const toolDefinition = JSON.stringify({ name: 'read', inputSchema: { type: 'object' } });

function serverState(serverId: string, overrides: Partial<TurnToolServerState> = {}) {
  return {
    serverId,
    connectionId: 'connection',
    published: true,
    accountMode: 'none' as const,
    serverInfo: { name: 'Reviewed server', version: '1' },
    discoveryTools: [{ name: 'read', revision: 'a'.repeat(64), definition: toolDefinition }],
    policyTools: [{ name: 'read', revision: 'a'.repeat(64), reviewed: true,
      costCents: 0, mode: 'allow' as const }],
    ...overrides,
  };
}

it('offers only reviewed, zero-cost Allow tools on published credential-free servers', async () => {
  const states = new Map([
    ['allow', serverState('allow')],
    ['memory', serverState('memory')],
    ['ask', serverState('ask', { policyTools: [{ name: 'read', revision: 'a'.repeat(64),
      reviewed: true, costCents: 0, mode: 'ask' }] })],
    ['block', serverState('block', { policyTools: [{ name: 'read', revision: 'a'.repeat(64),
      reviewed: true, costCents: 0, mode: 'block' }] })],
    ['unreviewed', serverState('unreviewed', { policyTools: [{ name: 'read',
      revision: 'a'.repeat(64), reviewed: false, costCents: 0, mode: 'allow' }] })],
    ['no-cost', serverState('no-cost', { policyTools: [{ name: 'read',
      revision: 'a'.repeat(64), reviewed: true, mode: 'allow' }] })],
    ['revision-changed', serverState('revision-changed', { policyTools: [{ name: 'read',
      revision: 'b'.repeat(64), reviewed: true, costCents: 0, mode: 'allow' }] })],
    ['credentials', serverState('credentials', { accountMode: 'personal' })],
    ['unpublished', serverState('unpublished', { published: false })],
  ]);
  const canUse = vi.fn((serverId: string, kind: 'person' | 'assistant') =>
    Promise.resolve(serverId !== 'revoked' &&
      !(serverId === 'assistant-denied' && kind === 'assistant')));
  states.set('revoked', serverState('revoked'));
  states.set('assistant-denied', serverState('assistant-denied'));
  states.set('person-denied', serverState('person-denied'));
  canUse.mockImplementation((serverId, kind) => Promise.resolve(
    serverId !== 'revoked' && !(serverId === 'person-denied' && kind === 'person') &&
    !(serverId === 'assistant-denied' && kind === 'assistant')));
  const rows = [...states.keys()].map(serverId => ({ serverId }));

  const tools = await buildTurnTools({
    rows,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 100,
    readServer: serverId => Promise.resolve(states.get(serverId)),
    canUse,
  });

  expect(tools).toHaveLength(1);
  expect(tools[0]).toMatchObject({
    key: 'oc_4100837357',
    serverId: 'allow',
    connectionId: 'connection',
    serverInfo: { name: 'Reviewed server', version: '1' },
    definitions: [toolDefinition], modes: { read: 'allow' as const },
  });
  expect(JSON.stringify(tools)).not.toContain('discoverResult');
  expect(JSON.stringify(tools)).not.toContain('review text');
  expect(canUse).toHaveBeenCalledWith('allow', 'person', 'person');
  expect(canUse).toHaveBeenCalledWith('allow', 'assistant', 'assistant');
});

it('offers a personal server only for the requester with a verified explicit choice', async () => {
  const state = serverState('personal', { accountMode: 'personal' });
  const input = {
    rows: [{ serverId: 'personal' }], requesterId: 'alice', assistantId: 'assistant',
    baseMessageBytes: 100, readServer: () => Promise.resolve(state),
    canUse: () => Promise.resolve(true),
    readSelection: (requesterId: string, serverId: string) => Promise.resolve(
      requesterId === 'alice' && serverId === 'personal'
        ? { profileId: 'alice-profile', profileRevision: 2, selectionRevision: 1,
          generation: 1 } : undefined),
  };
  const alice = await buildTurnTools(input);
  const bob = await buildTurnTools({ ...input, requesterId: 'bob' });

  expect(alice).toHaveLength(1);
  const frame = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
    text: 'Use a tool', token: 'signed-turn', expiresAt: Date.now() + 60_000,
    tools: alice };
  expect(parseComputerTurn(frame).tools).toEqual(alice);
  expect(Object.keys(alice[0]!).sort()).toEqual([
    'key', 'serverId', 'connectionId', 'serverInfo', 'definitions', 'modes',
  ].sort());
  expect(bob).toEqual([]);
});

async function offerDefinition(definition: string)
{
  const candidate = serverState('sample');
  const read = candidate.discoveryTools[0]!;
  read.definition = definition;
  function readServer()
  {
    return Promise.resolve(candidate);
  }
  function canUse()
  {
    return Promise.resolve(true);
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

it('drops whole servers when their definitions exceed the message budget', async () => {
  const rows = [{ serverId: 'first' }, { serverId: 'second' }];
  const first = serverState('first', {
    discoveryTools: [{ name: 'read', revision: 'a'.repeat(64),
      definition: JSON.stringify({ name: 'read', description: 'x'.repeat(200) }) }],
  });
  const second = serverState('second');

  const tools = await buildTurnTools({
    rows,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 120 * 1024 - 100,
    readServer: serverId => Promise.resolve(serverId === 'first' ? first : second),
    canUse: () => Promise.resolve(true),
  });

  expect(tools).toHaveLength(0);
});

it('uses a stable short key for the same server id', async () => {
  const input = {
    rows: [{ serverId: 'stable-server' }],
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 100,
    readServer: () => Promise.resolve(serverState('stable-server')),
    canUse: () => Promise.resolve(true),
  };

  const first = await buildTurnTools(input);
  const second = await buildTurnTools(input);

  expect(first[0]?.key).toBe(second[0]?.key);
});

it('fits the largest ordinary turn and attachments below the socket limit', async () => {
  const uploadRows: StoredEvent[] = [];
  const uploads = [];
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
    conversationId: 'chat', authorId: 'person', authorKind: 'human',
    utterance: '界'.repeat(32_000), contentType: 'text',
  });
  const message: StoredEvent = { sequence: 101, event: messageEvent };
  const rows = uploadRows;
  const conversationDetails = agentSessionData({
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'person',
    mode: 'agent_session',
  });
  const conversation: AgentSession = {
    ...conversationDetails,
    conversationId: 'chat',
    createdAt: new Date().toISOString(),
    assistantKind: 'personal',
  };
  const turn = turnMessage(conversation, rows, uploads, message, 'memory_free');
  expect(turn.attachments).toHaveLength(100);
  const messageData = messagePostedDataSchema.parse(messageEvent.data);
  const boundEvent = { ...messageEvent,
    data: { ...messageData, attachmentIds: ['file-1'] } };
  const boundMessage: StoredEvent = { sequence: 101, event: boundEvent };
  const boundTurn = turnMessage(conversation, rows, uploads,
    boundMessage, 'memory_free');
  expect(boundTurn.attachments.map(file => file.fileId)).toEqual(['file-1']);
  const baseMessageBytes = Buffer.byteLength(JSON.stringify(turn), 'utf8');
  const rowsForTools = Array.from({ length: 21 }, (_, index) => ({
    serverId: `server-${index}`,
  }));

  const tools = await buildTurnTools({
    rows: rowsForTools,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes,
    readServer: serverId => Promise.resolve(serverState(serverId, {
      discoveryTools: [{ name: 'read', revision: 'a'.repeat(64), definition: JSON.stringify({
        name: 'read', description: 'x'.repeat(1_300),
      }) }],
    })),
    canUse: () => Promise.resolve(true),
  });
  const fullTurn = { ...turn, tools };
  const fullTurnBytes = Buffer.byteLength(JSON.stringify(fullTurn), 'utf8');

  expect(tools.length).toBeGreaterThan(0);
  expect(tools.length).toBeLessThan(20);
  expect(fullTurnBytes).toBeLessThan(120 * 1024);
  expect(fullTurnBytes).toBeLessThan(128 * 1024);

  const nextServerId = `server-${tools.length}`;
  const nextServer = serverState(nextServerId, {
    discoveryTools: [{ name: 'read', revision: 'a'.repeat(64), definition: JSON.stringify({
      name: 'read', description: 'x'.repeat(1_300),
    }) }],
  });
  const nextKey = `oc_${createHash('sha256').update(nextServerId).digest('hex').slice(0, 10)}`;
  const nextEntry = {
    key: nextKey,
    serverId: nextServerId,
    connectionId: nextServer.connectionId,
    serverInfo: nextServer.serverInfo,
    definitions: [nextServer.discoveryTools[0]!.definition],
  };
  expect(Buffer.byteLength(JSON.stringify({ ...turn, tools: [...tools, nextEntry] }), 'utf8'))
    .toBeGreaterThan(120 * 1024);
});

it('keeps the first tool list for a message when a waiting turn is retried', async () => {
  const sentTurns = new Map<string, TurnDelivery>();
  const build = vi.fn(() => Promise.resolve([{ key: 'oc_4100837357', serverId: 'allow',
    connectionId: 'connection', definitions: [toolDefinition], modes: { read: 'allow' as const } }]));

  const first = await toolsForMessage(sentTurns, 'conversation', 'message', build);
  const retry = await toolsForMessage(sentTurns, 'conversation', 'message', build);

  expect(retry).toBe(first);
  expect(build).toHaveBeenCalledTimes(1);
});

function offersPersonalTurnTools() {
  expect(mayOfferTurnTools('personal', 'memory_free', true)).toBe(true);
  expect(mayOfferTurnTools('team', 'restricted', true)).toBe(false);
  expect(mayOfferTurnTools('team', 'memory_free', true)).toBe(false);
  expect(mayOfferTurnTools('personal', 'restricted', true)).toBe(true);
  expect(mayOfferTurnTools('personal', 'memory_free', false)).toBe(false);
}
it('offers tools to bound personal turns with or without Memory', offersPersonalTurnTools);

it('offers no more than 20 eligible servers', async () => {
  const rows = Array.from({ length: 21 }, (_, index) => ({ serverId: `server-${index}` }));

  const tools = await buildTurnTools({
    rows,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 100,
    readServer: serverId => Promise.resolve(serverState(serverId)),
    canUse: () => Promise.resolve(true),
  });

  expect(tools).toHaveLength(20);
});

it('leaves out entries the computer would refuse and repeated server keys', async () => {
  const rows = [
    { serverId: 'valid' },
    { serverId: 'bad:id' },
    { serverId: 'bad-connection' },
    { serverId: 'long-info' },
    { serverId: 'long-definition' },
    { serverId: 'valid' },
  ];

  const tools = await buildTurnTools({
    rows,
    requesterId: 'person',
    assistantId: 'assistant',
    baseMessageBytes: 100,
    readServer: serverId => {
      if (serverId === 'bad:id') return Promise.resolve(serverState(serverId));
      if (serverId === 'bad-connection') {
        return Promise.resolve(serverState(serverId, { connectionId: 'conn:1' }));
      }
      if (serverId === 'long-info') {
        return Promise.resolve(serverState(serverId, {
          serverInfo: { name: 'x'.repeat(201), version: '1' },
        }));
      }
      if (serverId === 'long-definition') {
        return Promise.resolve(serverState(serverId, {
          discoveryTools: [{ name: 'read', revision: 'a'.repeat(64),
            definition: 'x'.repeat(32_769) }],
        }));
      }
      return Promise.resolve(serverState(serverId));
    },
    canUse: () => Promise.resolve(true),
  });

  expect(tools).toHaveLength(1);
  expect(tools[0]).toMatchObject({ serverId: 'valid' });
});

async function offersReviewedAsk() {
  const state = serverState('ask', { policyTools: [{ name: 'read', revision: 'a'.repeat(64),
    reviewed: true, costCents: 0, mode: 'ask' }] });
  const input = { rows: [{ serverId: 'ask' }], requesterId: 'person', assistantId: 'assistant',
    baseMessageBytes: 100, readServer, canUse, approvalWaiting: true };
  function readServer() { return Promise.resolve(state); }
  function canUse() { return Promise.resolve(true); }
  expect(await buildTurnTools(input)).toEqual([]);
  Object.assign(state.discoveryTools[0]!, { review: { action: 'Save' } });
  expect(await buildTurnTools(input)).toMatchObject([{ modes: { read: 'ask' } }]);
}
it('offers Ask only when discovery includes its review', offersReviewedAsk);

async function refusesAskWithoutSupport() {
  const state = serverState('ask', {
    discoveryTools: [{ name: 'read', revision: 'a'.repeat(64), definition: toolDefinition,
      review: { action: 'Read' } }],
    policyTools: [{ name: 'read', revision: 'a'.repeat(64), reviewed: true,
      costCents: 0, mode: 'ask' }],
  });
  function readServer() { return Promise.resolve(state); }
  function canUse() { return Promise.resolve(true); }
  const input = { rows: [{ serverId: 'ask' }], requesterId: 'person', assistantId: 'assistant',
    baseMessageBytes: 100, readServer, canUse };
  expect(await buildTurnTools(input)).toEqual([]);
}
it('never offers Ask to a computer without approval support', refusesAskWithoutSupport);
