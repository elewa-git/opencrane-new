import { signal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { assert, expect, it, vi } from 'vitest';
import { UploadBatchStore } from './upload-batch.store';
import type { UploadFailure } from './upload-batch.types';

function noRevision(): number
{
  return 0;
}

function noMessages(): ChatRow[]
{
  return [];
}

function noTransfer(): Promise<void>
{
  return Promise.resolve();
}

function pendingUpload()
{
  let finish: () => void = missing;
  function missing()
  {
    throw new Error('No upload is waiting');
  }
  function hold(resolve: () => void)
  {
    finish = resolve;
  }
  const completed = new Promise<void>(hold);
  return { completed, finish };
}

function makeFile(name: string): File
{
  return new File(['contents'], name);
}

async function skipsAFileRemovedWhileEarlierFileUploads()
{
  const started: string[] = [];
  const firstName = 'first.txt';
  const first = pendingUpload();
  async function upload(file?: File): Promise<void>
  {
    if (!file)
      return;
    started.push(file.name);
    if (file.name === firstName)
      await first.completed;
  }
  const batch = new UploadBatchStore(upload, noRevision, noMessages);
  const sending = batch.send([makeFile(firstName), makeFile('removed.txt')]);
  const removed = batch.chips()[1];
  if (!removed)
    throw new Error('Missing queued file');
  batch.remove(removed.key);
  first.finish();
  await sending;
  assert.deepEqual(started, [firstName]);
}
it('skips a queued file removed while an earlier file uploads',
  skipsAFileRemovedWhileEarlierFileUploads);

function makeFailure(): UploadFailure
{
  return { file: makeFile('failed.txt'), key: 'failed-key', conversation: 'chat',
    error: 'Upload unavailable' };
}

function ignoresFailureAfterFileWasRemoved()
{
  const batch = new UploadBatchStore(noTransfer, noRevision, noMessages);
  const pending = { file: makeFile('removed.txt'), key: 'removed-key', conversation: 'chat' };
  batch.start(pending.file, pending.conversation, pending.key);
  batch.remove(pending.key);
  batch.failed(pending, 'Upload unavailable');
  assert.deepEqual(batch.failures(), []);
  assert.deepEqual(batch.chips(), []);
}
it('does not restore a removed file after a late upload failure',
  ignoresFailureAfterFileWasRemoved);

async function doesNotRetryWhileBatchIsRunning()
{
  const started: string[] = [];
  const active = pendingUpload();
  async function upload(file?: File): Promise<void>
  {
    if (file) {
      started.push(file.name);
      await active.completed;
      return;
    }
    started.push('retry');
  }
  const batch = new UploadBatchStore(upload, noRevision, noMessages);
  const originalFailure = makeFailure();
  batch.start(originalFailure.file, originalFailure.conversation, originalFailure.key);
  batch.failed(originalFailure, originalFailure.error);
  batch.finish();
  const sending = batch.send([makeFile('batch.txt')]);
  const failure = batch.failures()[0];
  if (!failure)
    throw new Error('Missing failed upload');
  await batch.retry(failure);
  assert.deepEqual(started, ['batch.txt']);
  active.finish();
  await sending;
}
it('does not start a failed-file retry while a batch is running',
  doesNotRetryWhileBatchIsRunning);

async function abortsAnActiveRemovedFile()
{
  const batch = new UploadBatchStore(noTransfer, noRevision, noMessages);
  const pending = batch.start(makeFile('active.txt'), 'chat', 'active-key');
  if (!pending)
    throw new Error('Missing active upload');
  function holdRequest()
  {
    // Wait for the selection to be removed before sending a reply.
  }
  function abortRequest(this: XMLHttpRequest)
  {
    this.dispatchEvent(new Event('abort'));
  }
  const send = vi.spyOn(XMLHttpRequest.prototype, 'send');
  const abort = vi.spyOn(XMLHttpRequest.prototype, 'abort');
  send.mockImplementation(holdRequest);
  abort.mockImplementation(abortRequest);
  try {
    const receipt = batch.sendFile(pending);
    assert.lengthOf(send.mock.calls, 1);
    assert.strictEqual(send.mock.calls[0]?.[0], pending.file);
    batch.remove(pending.key);
    assert.lengthOf(abort.mock.calls, 1);
    const failure = expect(receipt).rejects;
    await failure.toThrow('Upload unavailable');
  } finally {
    send.mockRestore();
    abort.mockRestore();
  }
  assert.isUndefined(batch.start(undefined, 'chat'));
}
it('aborts an active transfer when its file is removed', abortsAnActiveRemovedFile);

function waitsForDeliveryInEitherOrder()
{
  const deliveryEvent = 'file.delivered';
  for (const deliveryFirst of [false, true]) {
    const rows = signal<ChatRow[]>([]);
    const batch = new UploadBatchStore(noTransfer, noRevision, rows);
    batch.start(makeFile('ready.txt'), 'chat', 'request-key');
    const delivery: ChatRow = { id: 'delivered', position: 1,
      type: deliveryEvent, time: '2026-11-13T09:00:00Z', data: { fileId: 'file' } };
    if (deliveryFirst)
      rows.set([delivery]);
    batch.confirmed('file');
    assert.deepEqual(batch.confirmedIds(), ['file']);
    if (!deliveryFirst) {
      assert.strictEqual(batch.chips()[0]?.state, 'preparing');
      assert.deepEqual(batch.readyIds(), []);
      assert.strictEqual(batch.awaitingDelivery(), true);
      rows.set([delivery]);
    }
    assert.strictEqual(batch.chips()[0]?.state, 'ready');
    assert.deepEqual(batch.readyIds(), ['file']);
    assert.strictEqual(batch.awaitingDelivery(), false);
  }
}
it('uses delivery for both the visible chip and sendable ids in either event order',
  waitsForDeliveryInEitherOrder);
