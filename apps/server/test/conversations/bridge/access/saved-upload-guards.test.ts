import { history } from '@opencrane/event-store/event-history';
import { Readable } from 'node:stream';
import { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { chatHistory } from '@opencrane/conversations/commands';
import { assistantSnapshot, processConversation } from '../../../../src/chat/turns/bridge-conversation.ts';
import { turnMessage } from '@opencrane/conversations/bridge-input';
import type { ExecutionMode } from '@opencrane/conversations/admission/types';
import { saveInput, saveSession, saveUpload, savedSessionFixture }
  from '../../../support/conversations/saved-session.ts';

let fixture: Awaited<ReturnType<typeof savedSessionFixture>>;
async function initialise() {
  fixture = await savedSessionFixture();
}
async function close() {
  await fixture?.close();
}
beforeAll(initialise, 120_000);
afterAll(close);
afterEach(vi.restoreAllMocks);

async function excludesRestrictedAttachments() {
  const conversationId = 'restricted-attachments';
  const conversation = await saveSession(fixture, { conversationId, mode: 'restricted' });
  const upload = await saveUpload(fixture, conversationId);
  const message = await saveInput(fixture, conversationId, 'restricted');
  const rows = await chatHistory(fixture.nats.store, 'test', conversationId);
  const posted = rows.find(isMessage)!;
  function isMessage(row: typeof rows[number]) {
    return row.event.id === message.id;
  }
  const uploads = [upload.file];
  const unrestricted = turnMessage(conversation, rows, uploads, posted,
    'memory_free');
  expect(unrestricted.attachments).toEqual([
    { fileId: upload.file.fileId, name: 'notes.txt', mime: 'text/plain' },
  ]);
  const restricted = turnMessage(conversation, rows, uploads, posted,
    'restricted');
  expect(restricted.attachments).toEqual([]);
  expect(restricted.omittedAttachments).toBe(0);
}
it('excludes saved clean uploads from restricted input', excludesRestrictedAttachments);

async function suppressesHistoricalDelivery(mode: ExecutionMode) {
  const conversationId = `historical-${mode}`;
  const conversation = await saveSession(fixture, { conversationId, mode });
  const upload = await saveUpload(fixture, conversationId);
  const message = await saveInput(fixture, conversationId, mode);
  const lifecycle = await history(fixture.nats.store, 'computer-helper', 'test');
  const assistant = assistantSnapshot(lifecycle, 'team', 'test');
  const socket = vi.mockObject(WebSocket.prototype);
  const send = vi.spyOn(socket, 'send');
  send.mockImplementation(recordFrame);
  const frames: unknown[] = [];
  function recordFrame(data: unknown) {
    frames.push(JSON.parse(String(data)));
  }
  const delivered: string[] = [];
  function deliver(file: typeof upload.file) {
    delivered.push(file.fileId);
    return Promise.resolve();
  }
  const link = { connectionId: 1, socket, delivered: new Set<string>(),
    sentTurns: new Map(), sentStops: new Map(), deliver };
  function connection() {
    return Promise.resolve(link);
  }
  function readObject() {
    return Promise.resolve(Readable.from([upload.bytes]));
  }
  const objectRead = vi.spyOn(fixture.objects, 'getObject');
  objectRead.mockImplementation(readObject);
  const options = { ...fixture.options, objects: fixture.objects };
  const delivery = { refused: new Set<string>(), connection };
  await processConversation(options, fixture.tokens, conversation, assistant, delivery);
  expect(frames).toContainEqual(expect.objectContaining({ type: 'turn', id: message.id,
    executionMode: mode, attachments: [] }));
  expect(delivered).toEqual([]);
  expect(objectRead).not.toHaveBeenCalled();
  const rows = await chatHistory(fixture.nats.store, 'test', conversationId);
  expect(rows).toHaveLength(3);
}
it.each(['restricted', 'memory_free'] as const)(
  'keeps historical shared-assistant uploads off the computer in %s mode',
  suppressesHistoricalDelivery);
