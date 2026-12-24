/** @file Distinguish desktop bytes from the permission notices sent to a viewer. */

import { expect } from 'vitest';
import type { RawData, WebSocket } from 'ws';
import { until } from '@opencrane/authz/testing';
import { viewLeaseNoticeSchema } from '@opencrane/protocol-computers-viewing';
import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';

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
