import { expect, it } from 'vitest';
import { parseTurn } from '../../src/turns/input/turn-frame.ts';

const frame = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
  text: 'Use a tool', token: 'token', expiresAt: Date.now() + 60_000 };
const server = { key: 'oc_0123456789', serverId: 'fixture', connectionId: 'installed',
  modes: { write: 'allow' as const },
  serverInfo: { name: 'Fixture', version: '1' }, definitions: ['{"name":"write"}'] };

function parsesBoundedTools() {
  expect(parseTurn({ ...frame, tools: [server] })).toMatchObject({ tools: [server] });
  const ask = { ...server, modes: { write: 'ask' } };
  expect(parseTurn({ ...frame, tools: [ask] }).tools).toEqual([ask]);
  expect(parseTurn(frame)).not.toHaveProperty('tools');
  const invalidLists = [

    [{ ...server, modes: { write: 'block' } }],
    [{ ...server, modes: undefined }],
    [{ ...server, key: 'fixture' }], [{ ...server, serverId: 'bad/id' }],
    [{ ...server, connectionId: 'x'.repeat(201) }],
    [{ ...server, discoverResult: '{}' }], [{ ...server, unexpected: true }],
    [{ ...server, serverInfo: { name: 'Fixture', version: '1', instructions: 'private' } }],
    [{ ...server, definitions: [12] }], Array(21).fill(server),
    [{ ...server, definitions: ['x'.repeat(48 * 1024)] }],
  ];
  for (const tools of invalidLists) {
    expect(() => parseTurn({ ...frame, tools })).toThrow();
  }
  const unicodeServer = { ...server, definitions: ['界'.repeat(17 * 1024)] };
  expect(() => parseTurn({ ...frame, tools: [unicodeServer] })).toThrow();
}
it('accepts only a strict tool list within the server and UTF-8 byte limits', parsesBoundedTools);

function acceptsOnlyTheSharedClassOnRestrictedTurns() {
  const shared = parseTurn({ ...frame, executionMode: 'restricted',
    sharingClass: 'shared_only' });
  expect(shared.sharingClass).toBe('shared_only');
  expect(() => parseTurn({ ...frame, sharingClass: 'shared_only' })).toThrow();
  expect(() => parseTurn({ ...frame, executionMode: 'memory_free',
    sharingClass: 'shared_only' })).toThrow();
}
it('accepts the shared-only class only on restricted turns',
  acceptsOnlyTheSharedClassOnRestrictedTurns);

function acceptsOnlyPersonalPersonas() {
  const personal = { ...frame, assistantKind: 'personal', approvedPersona: 'Your name is Willow.' };
  expect(parseTurn(personal)).toMatchObject({ assistantKind: 'personal',
    approvedPersona: 'Your name is Willow.' });
  const memory = { ...personal, executionMode: 'restricted' };
  expect(parseTurn(memory)).toMatchObject({ approvedPersona: 'Your name is Willow.' });
  const invalid = [
    { ...personal, assistantKind: 'team' },
    { ...personal, assistantKind: undefined },
    { ...frame, assistantKind: 'unknown' },
    { ...personal, executionMode: 'restricted', sharingClass: 'shared_only' },
    { ...personal, executionMode: 'restricted', senderAttemptId: 'attempt',
      threadId: 'thread', messageId: 'message', rootId: 'root' },
    { ...personal, approvedPersona: '' },
    { ...personal, approvedPersona: 'a'.repeat(4097) },
    { ...personal, approvedPersona: '界'.repeat(1366) },
    { ...personal, approvedPersona: 42 },
  ];
  for (const turn of invalid) {
    function parseInvalidIdentity() {
      return parseTurn(turn);
    }
    expect(parseInvalidIdentity).toThrow();
  }
}
it('accepts a bounded approved persona only on personal turns', acceptsOnlyPersonalPersonas);
