/** @file Send one checked file to a computer and wait for proof that it arrived intact. */
import { fileDeliveredDataSchema } from '@opencrane/events-files';
import type { RawData, WebSocket } from 'ws';
import { z } from 'zod';
import { FileDeliveryOutcome, FileFrame } from '@opencrane/events-files/delivery';
import type { DeliveryFile, DeliveryOutcome, OutgoingFileFrame } from './delivery.types.ts';

/** Limit the whole transfer, including time spent waiting for a receipt. */
const deliveryTimeoutMs = 90_000;
/** Keep at most one 64 KiB block waiting to be written to the socket. */
const chunkBytes = 64 * 1024;
/** Close a connection that sends malformed JSON with the WebSocket policy violation code. */
const policyViolation = 1008;
/** Keep the close reason free of file details and other private messages. */
const invalidReceipt = 'Invalid file receipt';

const delivered = fileDeliveredDataSchema.shape;
const receiptSchema = z.object({
  type: z.literal(FileFrame.Received),
  fileId: delivered.fileId,
  // Even a short digest for this file must fail immediately instead of timing out.
  sha256: z.string(),
  outcome: delivered.outcome.default(FileDeliveryOutcome.Saved),
});

/** Ignore unrelated messages, but distinguish malformed JSON from an unrelated reply. */
function readReceipt(raw: Buffer)
{
  try
  {
    return receiptSchema.safeParse(JSON.parse(raw.toString()));
  }
  catch
  {
    // A parser error can quote private data from another message on the bridge.
    return undefined;
  }
}

/** Watch for this file only. Other work on the bridge must retain its listeners. */
function watchReceipt(socket: WebSocket, file: DeliveryFile)
{
  const receipt = Promise.withResolvers<DeliveryOutcome>();
  let interrupted = false;
  const timer = setTimeout(expired, deliveryTimeoutMs);

  /** Remove both listeners and the timer before another transfer can start. */
  function release()
  {
    clearTimeout(timer);
    socket.off('message', received);
    socket.off('close', closed);
  }

  /** A late send callback cannot change a completed result. */
  function fail(error: Error)
  {
    if (interrupted)
      return;
    interrupted = true;
    release();
    receipt.reject(error);
  }

  /** Keep a stalled computer from holding the delivery queue indefinitely. */
  function expired()
  {
    fail(new Error('File delivery timed out'));
  }

  /** Leave a disconnected upload available for delivery after reconnecting. */
  function closed()
  {
    fail(new Error('File delivery disconnected'));
  }

  /** Accept a receipt only for the exact upload and its original bytes. */
  function received(raw: RawData)
  {
    if (!Buffer.isBuffer(raw))
      return;
    const parsed = readReceipt(raw);
    if (!parsed)
    {
      fail(new Error(invalidReceipt));
      socket.close(policyViolation, invalidReceipt);
      return;
    }
    if (!parsed.success || parsed.data.fileId !== file.fileId)
      return;
    if (parsed.data.sha256 !== file.sha256)
    {
      fail(new Error('File digest mismatch'));
      return;
    }
    release();
    receipt.resolve(parsed.data.outcome);
  }

  /** Stop sends on failure. A matching receipt can arrive before the last flush callback. */
  function canSend()
  {
    return !interrupted;
  }

  socket.on('message', received);
  socket.once('close', closed);
  return { result: receipt.promise, fail, canSend };
}

/** Send one file in order and wait for the computer to confirm what it saved. */
export async function sendFile(socket: WebSocket, file: DeliveryFile, bytes: Buffer)
{
  const delivery = watchReceipt(socket, file);
  let offset = 0;

  /** Handle an immediate failure as well as an error reported after the write. */
  function send(frame: OutgoingFileFrame, written: (error?: Error) => void)
  {
    try
    {
      socket.send(JSON.stringify(frame), written);
    }
    catch (error)
    {
      delivery.fail(error instanceof Error ? error : new Error('Delivery failed'));
    }
  }

  /** Only the matching receipt can confirm that the computer has saved the file. */
  function sent(error?: Error)
  {
    if (error)
      delivery.fail(error);
  }

  /** Wait for each block to flush before encoding the next one. */
  function sendNext(error?: Error)
  {
    if (error || !delivery.canSend())
    {
      sent(error);
      return;
    }
    if (offset === bytes.length)
    {
      const end = { type: FileFrame.End } as const;
      send(end, sent);
      return;
    }
    const block = bytes.subarray(offset, offset + chunkBytes);
    const chunk = { type: FileFrame.Chunk, offset, bytes: block.toString('base64') } as const;
    offset += block.length;
    send(chunk, sendNext);
  }

  const begin = { type: FileFrame.Begin, ...file } as const;
  send(begin, sent);
  sendNext();
  return delivery.result;
}
