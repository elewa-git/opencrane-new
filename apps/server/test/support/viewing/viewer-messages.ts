/** @file Distinguish desktop bytes from the permission notices sent to a viewer. */

import assert from 'node:assert/strict';
import type { RawData, WebSocket } from 'ws';
import { until } from '@opencrane/authz/testing';
import { viewLeaseNoticeSchema } from '@opencrane/protocol-computers-viewing';
import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';

// Keep the expected wire values and timing bounds independent of the Server implementation.
const pausedLease = 'paused';
const failedAccessCheck = 4503;
const pauseDeadlineMs = 2000;
const earliestCloseMs = 9500;
const latestCloseMs = 12_500;

/** Wait for the first desktop bytes while ignoring permission messages. */
export function nextBinaryMessage(socket: WebSocket): Promise<Buffer>
{
  /** Keep the message, close and error listeners together until the first result. */
  function wait(resolve: (bytes: Buffer) => void, reject: (error: Error) => void)
  {
    /** Remove all three listeners before settling the promise. */
    function cleanup()
    {
      socket.off('message', receive);
      socket.off('close', closed);
      socket.off('error', failed);
    }

    /** Ignore notices until a complete binary message arrives. */
    function receive(bytes: RawData, binary: boolean)
    {
      if (!binary || !Buffer.isBuffer(bytes))
        return;
      cleanup();
      resolve(bytes);
    }

    /** Fail promptly if the viewer closes before the first picture. */
    function closed()
    {
      cleanup();
      reject(new Error('Viewer disconnected'));
    }

    /** Forward the original transport error to the test. */
    function failed(error: Error)
    {
      cleanup();
      reject(error);
    }

    socket.on('message', receive);
    socket.once('close', closed);
    socket.once('error', failed);
  }
  return new Promise<Buffer>(wait);
}

/** Measure confirmed permission changes on the receiving clock. */
export function recordLeaseNotices(socket: WebSocket)
{
  const notices: { notice: LeaseNotice; at: number }[] = [];

  /** Record a timestamp only after validating a complete text message. */
  function receive(bytes: RawData, binary: boolean)
  {
    if (binary)
      return;
    // ws delivers a text message in one Buffer, even when its data frames were split.
    if (!Buffer.isBuffer(bytes))
      throw new TypeError('Expected a text buffer for a viewing notice');
    const text = bytes.toString('utf8');
    const notice = viewLeaseNoticeSchema.parse(JSON.parse(text));
    const entry = { notice, at: performance.now() };
    notices.push(entry);
  }
  socket.on('message', receive);
  return notices;
}

/** Require a pause before a failed permission check ends the connection. */
export async function expectUnavailablePause(
  socket: WebSocket,
  failedAt: number,
  notices: ReturnType<typeof recordLeaseNotices>,
)
{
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

  /** Reject any picture bytes delivered once access has been paused. */
  function receive(_bytes: RawData, binary: boolean)
  {
    if (binary && notices.some(isPaused))
      binaryAfterPause = true;
  }

  /** Match the expected notice independently of the service code. */
  function isPaused(entry: (typeof notices)[number])
  {
    return entry.notice.lease === pausedLease;
  }

  /** Wait until the viewer has received a pause notice. */
  function paused()
  {
    return notices.some(isPaused);
  }

  socket.on('message', receive);
  await until(paused, pauseDeadlineMs);
  const pause = notices.find(isPaused);
  assert.ok(pause);
  assert.ok(pause.at - failedAt < pauseDeadlineMs);
  assert.equal(await closed, failedAccessCheck);
  assert.ok(performance.now() - pause.at >= earliestCloseMs);
  assert.ok(performance.now() - pause.at < latestCloseMs);
  assert.equal(binaryAfterPause, false);
  socket.off('message', receive);
}
