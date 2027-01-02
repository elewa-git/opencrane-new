import { once } from 'node:events';
import { expect, it, onTestFinished, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { sendFile } from '../../../src/files/delivery.ts';

const upload = {
  conversationId: 'conversation',
  fileId: 'letter',
  name: 'letter.txt',
  mime: 'text/plain',
  size: 1,
  sha256: 'a'.repeat(64),
  objectKey: 'letters/one',
  uploadedBy: 'alice',
};
const receipt = { type: 'file_received', fileId: upload.fileId, sha256: upload.sha256 };
const chunkSize = 64 * 1024;
const frameType = z.object({ type: z.string() }).catchall(z.json());

/** Hold each flush on a real socket without changing how it manages listeners. */
async function deliverySocket()
{
  const options = { host: '127.0.0.1', port: 0 };
  const server = new WebSocketServer(options);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('File delivery fixture has no port');
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}`);

  /** Restore the clock before closing either side of the local connection. */
  function shutdown()
  {
    vi.useRealTimers();
    vi.restoreAllMocks();
    socket.terminate();
    for (const peer of server.clients)
      peer.terminate();
    server.close();
  }
  onTestFinished(shutdown);
  await once(socket, 'open');

  const clock: Parameters<typeof vi.useFakeTimers>[0] = { toFake: ['setTimeout', 'clearTimeout'] };
  vi.useFakeTimers(clock);
  const frames: z.output<typeof frameType>[] = [];
  const chunks: Array<(error?: Error) => void> = [];
  const controls = new Map<string, (error?: Error) => void>();
  const observer = vi.fn<() => void>();
  socket.on('message', observer);
  socket.on('close', observer);

  /** Keep the frame until the test allows the send callback to run. */
  function hold<Frame>(data: Frame,
    callback?: Parameters<WebSocket['send']>[1] | Parameters<WebSocket['send']>[2])
  {
    if (typeof data !== 'string')
      throw new Error('The bridge expects JSON text frames');
    const frame = frameType.parse(JSON.parse(data));
    frames.push(frame);
    if (typeof callback !== 'function')
      return;
    if (frame.type === 'file_chunk')
      chunks.push(callback);
    else
      controls.set(frame.type, callback);
  }

  /** Let an awaited continuation send one more frame. */
  async function flush(error?: Error)
  {
    expect(chunks).toHaveLength(1);
    const callback = chunks.shift();
    callback?.(error);
    await Promise.resolve();
  }

  /** Do not let a transfer remove other bridge listeners. */
  function expectReleased()
  {
    expect(socket.listeners('message')).toEqual([observer]);
    expect(socket.listeners('close')).toEqual([observer]);
    expect(vi.getTimerCount()).toBe(0);
  }

  const writes = vi.spyOn(socket, 'send');
  writes.mockImplementation(hold);
  const close = vi.spyOn(socket, 'close');
  close.mockImplementation(vi.fn<() => void>());
  return { socket, frames, flush, expectReleased, writes, close, controls };
}

/** Exercise the legacy acknowledgement and a computer keeping the member's edited copy. */
async function deliversInOrder()
{
  const { socket, frames, flush, expectReleased } = await deliverySocket();
  const bytes = Buffer.alloc(chunkSize + 3, 'a');
  bytes.write('end', chunkSize);
  const file = { ...upload, size: bytes.length };
  const sending = sendFile(socket, file, bytes);
  const begin = { type: 'file_begin', ...file };
  const first = { type: 'file_chunk', offset: 0, bytes: bytes.subarray(0, chunkSize).toString('base64') };
  expect(frames).toEqual([begin, first]);

  await flush();
  const second = { type: 'file_chunk', offset: chunkSize, bytes: Buffer.from('end').toString('base64') };
  expect(frames).toHaveLength(3);
  expect(frames[2]).toEqual(second);
  await flush();
  expect(frames).toHaveLength(4);
  expect(frames[3]).toEqual({ type: 'file_end' });

  const foreign = { ...receipt, fileId: 'different' };
  const malformed = { ...receipt, outcome: 'invalid' };
  socket.emit('message', Buffer.from(JSON.stringify(foreign)));
  socket.emit('message', Buffer.from(JSON.stringify(malformed)));
  socket.emit('message', Buffer.from('{}'));
  socket.emit('message', new ArrayBuffer(4));
  expect(socket.listenerCount('message')).toBe(2);
  socket.emit('message', Buffer.from(JSON.stringify(receipt)));
  await expect(sending).resolves.toBe('saved');
  expectReleased();

  const retry = sendFile(socket, upload, Buffer.from('a'));
  await flush();
  const kept = { ...receipt, outcome: 'kept_existing' };
  socket.emit('message', Buffer.from(JSON.stringify(kept)));
  await expect(retry).resolves.toBe('kept_existing');
  expectReleased();
}

it('flushes one chunk at a time and accepts only the matching receipt', deliversInOrder);

/** A reply may be handled before the sender sees the final flush callback. */
async function acceptsEarlyReceipt()
{
  const { socket, frames, flush, expectReleased } = await deliverySocket();
  const sending = sendFile(socket, upload, Buffer.from('a'));
  socket.emit('message', Buffer.from(JSON.stringify(receipt)));
  await expect(sending).resolves.toBe('saved');
  expectReleased();
  await flush();
  expect(frames[2]).toEqual({ type: 'file_end' });
  expectReleased();
}

it('releases an early matching receipt without dropping the end frame', acceptsEarlyReceipt);

/** A mismatched digest must fail immediately even when it is the wrong length. */
async function rejectsWrongDigest()
{
  const { socket, flush, expectReleased } = await deliverySocket();
  const sending = sendFile(socket, upload, Buffer.from('a'));
  await flush();
  const mismatch = { ...receipt, sha256: 'wrong' };
  socket.emit('message', Buffer.from(JSON.stringify(mismatch)));
  await expect(sending).rejects.toThrow('File digest mismatch');
  expectReleased();
}

it('rejects a receipt with the wrong digest and releases the listeners', rejectsWrongDigest);

/** Keep the existing policy close for invalid JSON. */
async function rejectsInvalidJson()
{
  const { socket, close, expectReleased } = await deliverySocket();
  const sending = sendFile(socket, upload, Buffer.from('a'));
  socket.emit('message', Buffer.from('{'));
  await expect(sending).rejects.toThrow('Invalid file receipt');
  expect(close).toHaveBeenCalledExactlyOnceWith(1008, 'Invalid file receipt');
  expectReleased();
}

it('closes the socket on malformed receipt JSON', rejectsInvalidJson);

/** Do not replace a send error with a timeout or a generic failure. */
async function reportsChunkFailure()
{
  const { socket, frames, flush, expectReleased } = await deliverySocket();
  const sending = sendFile(socket, upload, Buffer.from('a'));
  const failure = new Error('Write failed');
  await flush(failure);
  await expect(sending).rejects.toBe(failure);
  expect(frames).toHaveLength(2);
  expectReleased();
}

it('preserves the chunk send error without sending an end frame', reportsChunkFailure);

/** A failed header or final frame must reach the caller before a disconnect can hide the cause. */
async function reportsFrameFailure(kind: string)
{
  const { socket, flush, controls, expectReleased } = await deliverySocket();
  const sending = sendFile(socket, upload, Buffer.from('a'));
  if (kind === 'file_end')
    await flush();
  const failure = new Error('Frame send failed');
  const callback = controls.get(kind);
  callback?.(failure);
  socket.emit('close', 1000, Buffer.alloc(0));
  await expect(sending).rejects.toBe(failure);
  expectReleased();
}

it.each(['file_begin', 'file_end'])('preserves a late error on %s', reportsFrameFailure);

/** Even the first send can fail before a flush callback exists. */
async function releasesAfterBeginFailure()
{
  const { socket, writes, expectReleased } = await deliverySocket();
  const failure = new Error('Socket not ready');
  function unavailable(): never
  {
    throw failure;
  }
  writes.mockImplementationOnce(unavailable);
  const sending = sendFile(socket, upload, Buffer.from('a'));
  await expect(sending).rejects.toBe(failure);
  expect(writes).toHaveBeenCalledTimes(1);
  expectReleased();
}

it('releases listeners and the timer when the first send throws', releasesAfterBeginFailure);

/** A late callback cannot revive a transfer after its socket closes. */
async function stopsDisconnectedTransfer()
{
  const { socket, frames, flush, expectReleased } = await deliverySocket();
  const bytes = Buffer.alloc(chunkSize + 1);
  const file = { ...upload, size: bytes.length };
  const sending = sendFile(socket, file, bytes);
  socket.emit('close', 1000, Buffer.alloc(0));
  await expect(sending).rejects.toThrow('File delivery disconnected');
  expectReleased();
  await flush();
  expect(frames).toHaveLength(2);
}

it('ignores a late chunk flush after disconnect', stopsDisconnectedTransfer);

/** A stalled transfer keeps its original 90-second limit, including the final chunk. */
async function stopsExpiredTransfer()
{
  const { socket, frames, flush, expectReleased } = await deliverySocket();
  const sending = sendFile(socket, upload, Buffer.from('a'));
  const refusal = expect(sending).rejects.toThrow('File delivery timed out');
  await vi.advanceTimersByTimeAsync(89_999);
  expect(socket.listenerCount('message')).toBe(2);
  await vi.advanceTimersByTimeAsync(1);
  await refusal;
  expectReleased();
  await flush();
  expect(frames).toHaveLength(2);
}

it('ignores a late final flush at the original timeout', stopsExpiredTransfer);
