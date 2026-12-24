/** @file Match live computer replies to the specific tool call and computer generation. */
import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { z } from 'zod';

import type { ComputerFrame } from '@opencrane/conversations/computer-frame/types';
import { originalCallStatusSchema } from '@opencrane/protocol-tools-call-status';
import { ApprovalFrame } from '@opencrane/protocol-tools-call-status/waiting';
import type { RetainedCall } from '@opencrane/tools-approvals/types';

const maximumPendingReads = 64;
const receiptTimeoutMs = 1_500;
const maximumCallIdLength = 200;
const text = z.string();
const requiredText = text.min(1);
const integer = z.int();
const signalSchema = z.strictObject({
  approvalId: originalCallStatusSchema.shape.approvalId,
  callId: requiredText.max(maximumCallIdLength),
  turnId: text,
  conversationId: text,
  computerId: text,
  generation: integer.positive(),
  serverId: text,
  connectionId: text,
  toolName: text,
  expiresAt: z.iso.datetime(),
});

type PendingRead = {
  approvalId: string;
  resolve: (signal: RetainedCall | undefined) => void;
  timer: NodeJS.Timeout;
};

/** Track requests on one socket until a matching reply, a timeout or disconnection. */
export function bridgeRetainedCalls(socket: WebSocket,
  computerId: string, generation: number | undefined)
{
  const pending = new Map<string, PendingRead>();

  /** Ask for fresh proof without giving the computer permission to repeat the call. */
  function read(approvalId: string): Promise<RetainedCall | undefined>
  {
    if (socket.readyState !== socket.OPEN || !generation || pending.size >= maximumPendingReads)
      return Promise.resolve(undefined);

    /** Use a distinct id for each reader, including two tabs viewing the same call. */
    function sendRead(resolve: PendingRead['resolve'])
    {
      const readId = randomUUID();

      /** Release the request after a timeout or a failed send. */
      function resolveWithoutProof()
      {
        pending.delete(readId);
        resolve(undefined);
      }

      const timer = setTimeout(resolveWithoutProof, receiptTimeoutMs);
      timer.unref();
      const waiting = { approvalId, resolve, timer };
      pending.set(readId, waiting);
      try {
        const frame = { type: ApprovalFrame.Read, readId, approvalId };
        const encoded = JSON.stringify(frame);
        socket.send(encoded);
      } catch {
        clearTimeout(timer);
        resolveWithoutProof();
      }
    }

    return new Promise<RetainedCall | undefined>(sendRead);
  }

  /** Consume a status reply once and reject any mismatched or private fields. */
  function receive(frame: ComputerFrame): boolean
  {
    if (!frame || frame.type !== ApprovalFrame.Reply)
      return false;
    if (!('readId' in frame) || typeof frame.readId !== 'string')
      return true;

    const waiting = pending.get(frame.readId);
    if (!waiting)
      return true;
    pending.delete(frame.readId);
    clearTimeout(waiting.timer);
    if (!('signal' in frame)) {
      waiting.resolve(undefined);
      return true;
    }

    const parsed = signalSchema.safeParse(frame.signal);
    const signal = parsed.success ? parsed.data : undefined;
    const matching = signal?.approvalId === waiting.approvalId &&
      signal.computerId === computerId && signal.generation === generation;
    waiting.resolve(matching ? signal : undefined);
    return true;
  }

  /** Release every pending reader when the original computer disconnects. */
  function close()
  {
    for (const waiting of pending.values()) {
      clearTimeout(waiting.timer);
      waiting.resolve(undefined);
    }
    pending.clear();
  }
  socket.once('close', close);
  return { read, receive };
}
