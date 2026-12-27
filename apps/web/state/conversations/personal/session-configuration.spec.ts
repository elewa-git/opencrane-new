import { assert } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import { ChatSessionStore } from '../session/chat-session.store';
import { SOCKET_FACTORY } from '../../connection/socket-factory';
import type { SocketLike } from '../../connection/websocket.types';

const wire = {
  ready: 'ready',
  team: 'team',
  personal: 'personal',
  memoryFree: 'memory_free',
  restricted: 'restricted',
} as const;

function createSocket(): SocketLike
{
  return { readyState: 1, onopen: null, onmessage: null, onclose: null, onerror: null,
    send: vi.fn(), close: vi.fn() };
}
function historyReply(): Promise<Response>
{
  const feed = { rows: [], position: 0, generation: 1, computerState: wire.ready };
  return Promise.resolve(new Response(JSON.stringify(feed)));
}
function rejectsUnusedServerConfiguration()
{
  const row = {
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'me',
    createdAt: '2026-11-16T00:00:00Z', assistantKind: wire.team,
    sessionConfiguration: { executionMode: wire.memoryFree },
  };
  const result = chatListSchema.safeParse({ rows: [row] });
  assert.strictEqual(result.success, false);
}
it('rejects the unused server session configuration field', rejectsUnusedServerConfiguration);

async function selectsDefaultFromExistingFacts(assistantKind: typeof wire.personal | typeof wire.team)
{
  const rows = chatListSchema.parse({ rows: [{ conversationId: 'chat', assistantId: 'assistant',
    createdBy: 'me', createdAt: '2026-11-16T00:00:00Z', assistantKind }] }).rows;
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  fetchMock.mockImplementation(historyReply);
  const socketProvider = { provide: SOCKET_FACTORY, useValue: createSocket };
  TestBed.configureTestingModule({ providers: [ChatSessionStore, socketProvider] });
  const chat = TestBed.inject(ChatSessionStore);
  try {
    chat.sessions.showSessions(rows);
    await chat.select('chat');
    const expectedMode = assistantKind === wire.personal ? wire.memoryFree : wire.restricted;
    assert.strictEqual(chat.executionMode(), expectedMode);
  } finally {
    chat.ngOnDestroy();
  }
}
it.each([wire.personal, wire.team] as const)(
  'selects the existing %s composer default without adding response fields',
  selectsDefaultFromExistingFacts);
