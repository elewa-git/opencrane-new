import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { assert, expect, it } from 'vitest';
import { chatCommand } from '@opencrane/conversations/commands';
import { event, natsFixture } from '@opencrane/event-store/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { fileCommand } from '@opencrane/files-submission/commands';
import { computerChannel } from '../../../../../computer/test/support/bridge/channel.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import { AssistantKind, SharedEvent } from '../../examples.ts';

const fileUploaded = 'file.uploaded';
const conversationRefused = 'conversation_refused';

async function refusesQueuedFileAfterRemoval()
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/bridge-file-access-`);

  const joined = event('joined', 'member-alice', SharedEvent.MemberJoined);
  joined.data = { ...joined.data, memberId: 'alice' };
  const assistant: EventEnvelope = event('assistant', 'assistant-assistant', SharedEvent.AssistantCreated);
  assistant.data = { assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal };
  await nats.seed([joined, assistant]);
  const member = { silo: 'test', memberId: 'alice' };
  const creation = { id: 'create', conversationId: 'chat', assistantId: 'assistant' };
  await chatCommand(nats.store, member, creation);
  const bytes = Buffer.from('Private queued file');
  const hash = createHash('sha256');
  hash.update(bytes);
  const file = { conversationId: 'chat', fileId: 'queued-file', name: 'notes.txt',
    mime: 'text/plain', size: bytes.length, sha256: hash.digest('hex'),
    objectKey: 'test/chat/queued-file', uploadedBy: 'alice' };
  await fileCommand(nats.store, { silo: 'test', memberId: 'alice', eventId: 'upload',
    type: fileUploaded, value: file });
  const removed: EventEnvelope = event('removed', 'member-alice', 'member.removed');
  removed.data = { memberId: 'alice', removedBy: 'owner' };
  const invited = event('later-invitation', 'member-alice', 'member.invited');
  invited.data = { ...invited.data, memberId: 'alice' };
  await nats.seed([removed, invited]);
  const before = await nats.store.head('conversation-chat');
  let deliveredBytes = 0;
  type FileReceiver = NonNullable<Parameters<typeof computerChannel>[0]['file']>;
  const receiveFile: FileReceiver = (_metadata, content) =>
  {
    deliveredBytes += content.length;
    return Promise.resolve();
  };
  function rpc()
  {
    return Promise.resolve({});
  }
  function grant()
  {
    return Promise.resolve();
  }
  function credential()
  {
    return { value: 'computer', expiresAt: Date.now() + 60_000 };
  }
  const driver = { journal: `${directory}/reports`, rpc, grant, credential, file: receiveFile };
  const { server, channel, listen } = computerChannel(driver);
  const address = await listen();
  const options = { silo: 'test', store: nats.store };
  const input = { computerId: 'computer', assistantId: 'assistant', bearer: 'computer',
    url: `ws://127.0.0.1:${address.port}/bridge` };
  const link = await connectBridge(options, input);
  try {
    const delivery = expect(link.deliver(file, bytes));
    await delivery.rejects.toMatchObject({ kind: conversationRefused });
    assert.strictEqual(deliveredBytes, 0);
    assert.strictEqual(await nats.store.head('conversation-chat'), before);
  } finally {
    link.socket.terminate();
    await link.settled();
    await channel.close();
    server.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}
it('refuses queued file bytes before sending them to a computer after removal and invitation',
  refusesQueuedFileAfterRemoval);
