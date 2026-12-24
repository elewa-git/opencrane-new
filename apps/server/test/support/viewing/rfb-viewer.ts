import { viewLeaseNoticeSchema } from '@opencrane/protocol-computers-viewing';
import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { expect } from 'vitest';
import { until } from '@opencrane/authz/testing';
import { WebSocket, type RawData } from 'ws';
import type { Duplex } from 'node:stream';

/** Decode real raw rectangles. A successful handshake alone is not framebuffer proof. */
export async function rfbViewer<T extends WebSocket | Duplex>(socket: T) {
  let buffer: Buffer = Buffer.alloc(0);
  const send = (bytes: Buffer) => { if (socket instanceof WebSocket) socket.send(bytes); else socket.write(bytes); };
  function receive(bytes: RawData, binary = true) {
    if (binary && Buffer.isBuffer(bytes)) buffer = Buffer.concat([buffer, bytes]);
  }
  socket.on(socket instanceof WebSocket ? 'message' : 'data', receive);
  const take = async (count: number) => {
    await until(() => { if ((socket instanceof WebSocket ? socket.readyState === socket.CLOSED : socket.destroyed)) throw new Error('Viewer disconnected'); return buffer.length >= count; });
    const out = buffer.subarray(0, count); buffer = buffer.subarray(count); return out;
  };
  if (socket instanceof WebSocket) await once(socket, 'open');
  expect((await take(12)).toString()).toBe('RFB 003.008\n');
  for (const byte of Buffer.from('RFB 003.008\n')) send(Buffer.from([byte]));
  const count = (await take(1))[0]!; expect(await take(count)).toContain(1); send(Buffer.from([1]));
  expect((await take(4)).readUInt32BE()).toBe(0); send(Buffer.from([1]));
  const init = await take(24), width = init.readUInt16BE(), height = init.readUInt16BE(2); await take(init.readUInt32BE(20));
  expect([width, height]).toEqual([800, 600]);
  const format = Buffer.alloc(20); init.copy(format, 4, 4, 20);
  send(Buffer.concat([format, Buffer.from([2, 0, 0, 1, 0, 0, 0, 0])]));
  const request = Buffer.alloc(10); request[0] = 3; request.writeUInt16BE(width, 6); request.writeUInt16BE(height, 8);
  const refresh = async () => {
    send(request);
    let type = (await take(1))[0];
    while (type === 253 || type === 254) { await take((await take(4)).readUInt32BE()); type = (await take(1))[0]; }
    expect(type).toBe(0); const rectangles = (await take(3)).readUInt16BE(1), hash = createHash('sha256'); let pixels = 0;
    for (let i = 0; i < rectangles; i++) {
      const rectangle = await take(12); expect(rectangle.readInt32BE(8)).toBe(0);
      const count = rectangle.readUInt16BE(4)*rectangle.readUInt16BE(6); pixels += count; hash.update(await take(count*(init[4]!/8)));
    }
    return { pixels, hash: hash.digest('hex') };
  };
  return { socket, request, refresh, first: await refresh() };
}

/** Wait for the first desktop bytes while ignoring permission messages. */
export function nextBinaryMessage(socket: WebSocket): Promise<Buffer> {
  function wait(resolve: (bytes: Buffer) => void, reject: (error: Error) => void) {
    function cleanup() {
      socket.off('message', receive);
      socket.off('close', closed);
      socket.off('error', failed);
    }
    function receive(bytes: RawData, binary: boolean) {
      if (!binary || !Buffer.isBuffer(bytes)) return;
      cleanup();
      resolve(bytes);
    }
    function closed() { cleanup(); reject(new Error('Viewer disconnected')); }
    function failed(error: Error) { cleanup(); reject(error); }
    socket.on('message', receive);
    socket.once('close', closed);
    socket.once('error', failed);
  }
  return new Promise<Buffer>(wait);
}

/** Measure confirmed permission changes on the receiving clock. */
export function recordLeaseNotices(socket: WebSocket) {
  const notices: { notice: LeaseNotice; at: number }[] = [];
  function receive(bytes: RawData, binary: boolean) {
    if (binary)
      return;
    // ws delivers a text message in one Buffer, even when its data frames were split.
    if (!Buffer.isBuffer(bytes))
      throw new TypeError('Expected a text buffer for a viewing notice');
    const text = bytes.toString('utf8');
    const notice = viewLeaseNoticeSchema.parse(JSON.parse(text));
    notices.push({ notice, at: performance.now() });
  }
  socket.on('message', receive);
  return notices;
}

/** Require a pause before a failed permission check ends the connection. */
export async function expectUnavailablePause(socket: WebSocket, failedAt: number,
  notices: ReturnType<typeof recordLeaseNotices>) {
  /** Capture only the code used to distinguish a failed permission check. */
  function waitForClose(resolve: (code: number) => void, reject: (error: Error) => void)
  {
    /** Remove the opposite listener once the connection has ended. */
    function onClose(code: number): void
    {
      socket.off('error', onError);
      resolve(code);
    }

    /** Preserve the transport failure instead of reporting a false close code. */
    function onError(error: Error): void
    {
      socket.off('close', onClose);
      reject(error);
    }

    socket.once('close', onClose);
    socket.once('error', onError);
  }
  const closed = new Promise<number>(waitForClose);
  let binaryAfterPause = false;
  function receive(_bytes: RawData, binary: boolean) {
    if (binary && notices.some(isPaused)) binaryAfterPause = true;
  }
  function isPaused(entry: (typeof notices)[number]) { return entry.notice.lease === 'paused'; }
  function paused() { return notices.some(isPaused); }
  socket.on('message', receive);
  await until(paused, 2000);
  const pause = notices.find(isPaused)!;
  expect(pause.at - failedAt).toBeLessThan(2000);
  expect(await closed).toBe(4503);
  expect(performance.now() - pause.at).toBeGreaterThanOrEqual(9500);
  expect(performance.now() - pause.at).toBeLessThan(12_500);
  expect(binaryAfterPause).toBe(false);
  socket.off('message', receive);
}
