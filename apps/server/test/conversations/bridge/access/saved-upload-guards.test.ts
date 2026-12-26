/** @file Check that replay cannot send a saved upload to a restricted or shared turn. */
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

import { computerFrameSchema } from '@opencrane/conversations-frames';
import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import type { ExecutionMode } from '@opencrane/conversations/admission/types';
import { turnMessage } from '@opencrane/conversations/bridge-input';
import { chatHistory } from '@opencrane/conversations/commands';
import type { TurnDelivery } from '@opencrane/conversations/tool-delivery';
import { history } from '@opencrane/event-store/event-history';

import {
  assistantSnapshot, processConversation,
} from '../../../../src/chat/turns/bridge-conversation.ts';
import type { BridgeLink } from '../../../../src/chat/turns/bridge-conversation.types.ts';
import {
  saveInput, saveSession, saveUpload, savedSessionFixture,
} from '../../../support/conversations/saved-session.ts';
import { AssistantKind, Execution, SessionFrame } from '../../examples.ts';

const savedModes = [Execution.Restricted, Execution.MemoryFree] as const;

let fixture: Awaited<ReturnType<typeof savedSessionFixture>>;

async function initialise()
{
  fixture = await savedSessionFixture();
}

async function close()
{
  await fixture?.close();
}

beforeAll(initialise, 120_000);
afterAll(close);
afterEach(vi.restoreAllMocks);

async function excludesRestrictedAttachments()
{
  const conversationId = 'restricted-attachments';
  const session = { conversationId, mode: Execution.Restricted } as const;
  const conversation = await saveSession(fixture, session);
  const upload = await saveUpload(fixture, conversationId);
  const message = await saveInput(fixture, conversationId, Execution.Restricted);
  const rows = await chatHistory(fixture.nats.store, 'test', conversationId);
  function isMessage(row: typeof rows[number])
  {
    return row.event.id === message.id;
  }
  const posted = rows.find(isMessage)!;
  const uploads = [upload.file];
  const unrestricted = turnMessage(conversation, rows, uploads, posted, Execution.MemoryFree);
  const attachment = { fileId: upload.file.fileId, name: 'notes.txt', mime: 'text/plain' };
  assert.deepEqual(unrestricted.attachments, [attachment]);
  const restricted = turnMessage(conversation, rows, uploads, posted, Execution.Restricted);
  assert.deepEqual(restricted.attachments, []);
  assert.equal(restricted.omittedAttachments, 0);
}
it('excludes saved clean uploads from restricted input', excludesRestrictedAttachments);

async function suppressesHistoricalDelivery(mode: ExecutionMode)
{
  const conversationId = `historical-${mode}`;
  const session = { conversationId, mode };
  const conversation = await saveSession(fixture, session);
  const upload = await saveUpload(fixture, conversationId);
  const message = await saveInput(fixture, conversationId, mode);
  const lifecycle = await history(fixture.nats.store, 'computer-helper', 'test');
  const assistant = assistantSnapshot(lifecycle, AssistantKind.Team, 'test');
  const socket = vi.mockObject(WebSocket.prototype);
  const send = vi.spyOn(socket, 'send');
  const frames: ComputerFrame[] = [];
  function recordFrame(data: string | number | object)
  {
    // Keep the original attachment fields visible to the assertion.
    if (typeof data !== 'string')
      throw new Error('Expected a text turn');
    const frame = computerFrameSchema.parse(JSON.parse(data));
    frames.push(frame);
  }
  send.mockImplementation(recordFrame);
  const delivered: string[] = [];
  function deliver(file: typeof upload.file)
  {
    delivered.push(file.fileId);
    return Promise.resolve();
  }
  const link: BridgeLink = {
    connectionId: 1, socket, delivered: new Set<string>(),
    sentTurns: new Map<string, TurnDelivery>(), sentStops: new Map<string, number>(), deliver,
  };
  function connection()
  {
    return Promise.resolve(link);
  }
  function readObject()
  {
    const bytes = Readable.from([upload.bytes]);
    return Promise.resolve(bytes);
  }
  const objectRead = vi.spyOn(fixture.objects, 'getObject');
  objectRead.mockImplementation(readObject);
  const options = { ...fixture.options, objects: fixture.objects };
  const delivery = { refused: new Set<string>(), connection };
  await processConversation(options, fixture.tokens, conversation, assistant, delivery);
  const turn = { type: SessionFrame.Turn, id: message.id, executionMode: mode, attachments: [] };
  const frameCheck = expect(frames);
  frameCheck.toContainEqual(expect.objectContaining(turn));
  assert.deepEqual(delivered, []);
  const readCheck = expect(objectRead);
  readCheck.not.toHaveBeenCalled();
  const rows = await chatHistory(fixture.nats.store, 'test', conversationId);
  assert.equal(rows.length, 3);
}
it.each(savedModes)(
  'keeps historical shared-assistant uploads off the computer in %s mode',
  suppressesHistoricalDelivery);
