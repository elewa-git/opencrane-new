/** @file Check Remote Framebuffer messages before Server forwards any desktop or input bytes. */

import type { DesktopWriter } from './stream.types.ts';
import {
  bytesPerPixel,
  ClientMessage,
  DesktopMessage,
  isNotice,
  maximumFrameBytes,
  maximumNameBytes,
  maximumNoticeBytes,
  maximumRectangles,
  protocolVersion,
  rawEncodingRequest,
} from './wire.ts';

const maximumPendingInputBytes = 8192;
const maximumPointerCoordinate = 4096;
const maximumEncodings = 256;
const expectedChannelOffsets = '0,8,16';
const incomplete = 0;
const refusedSize = -1;
const clientSetupMessages = 3;
const desktopSetupMessages = 4;

/** Keep desktop viewers read-only even when a message spans several packets. */
export function viewerStream(forward: (bytes: Buffer) => void, refuse: () => void)
{
  return clientStream(forward, refuse, false);
}

/** Forward input only while the same session holds the writer lease. */
export function writerStream(
  slot: DesktopWriter,
  leaseId: string,
  writerSessionId: string,
  forward: (bytes: Buffer, signal: AbortSignal) => void | Promise<void>,
  refuse: () => void = noAction,
)
{
  /** Recheck the lease before accepting each complete message. */
  function allowed()
  {
    return slot.allows(leaseId, writerSessionId);
  }

  /** Stop input before reporting a refused message to the caller. */
  function closeWriter()
  {
    slot.close();
    refuse();
  }

  /** Close the writer when its slot can no longer accept input. */
  function send(bytes: Buffer)
  {
    if (!slot.send(bytes, forward))
      closeWriter();
  }
  return clientStream(send, closeWriter, true, allowed);
}

/** Let callers omit a notification when closing the slot is enough. */
function noAction()
{}

/** Check a stream of bytes because WebSocket packets may split or combine RFB messages. */
function clientStream(
  forward: (bytes: Buffer) => void,
  refuse: () => void,
  writer: boolean,
  allowed: () => boolean = alwaysAllowed,
)
{
  let pending: Buffer = Buffer.alloc(0);
  let stage = 0;
  let refused = false;

  /** Discard pending client data and stop forwarding after the first refusal. */
  function reject()
  {
    refused = true;
    pending = Buffer.alloc(0);
    refuse();
  }

  /** Keep incomplete messages until the next packet arrives. */
  function receive(bytes: Buffer)
  {
    if (refused)
      return;
    if (pending.length + bytes.length > maximumPendingInputBytes)
      return reject();
    pending = Buffer.concat([pending, bytes]);
    while (pending.length) {
      const size = messageSize(pending, stage, writer);
      if (size < 0)
        return reject();
      if (!size || pending.length < size)
        return;
      const message = pending.subarray(0, size);
      if (!allowed())
        return reject();
      if (!validClientMessage(stage, message, writer))
        return reject();
      // Do not negotiate clipboard, continuous updates or Kasm extensions.
      if (stage === clientSetupMessages && message[0] === ClientMessage.SetEncodings)
        forward(rawEncodingRequest());
      else
        forward(message);
      pending = pending.subarray(size);
      if (stage < clientSetupMessages)
        stage++;
    }
  }
  return receive;
}

/** Allow display requests without requiring a writer lease. */
function alwaysAllowed()
{
  return true;
}

/** Check the handshake and restrict keyboard and pointer input to the writer. */
function validClientMessage(stage: number, message: Buffer, writer: boolean)
{
  if (stage < clientSetupMessages) {
    const expected = stage === 0 ? Buffer.from(protocolVersion) : Buffer.from([1]);
    return message.equals(expected);
  }
  if (!validDisplayMessage(stage, message))
    return false;
  const kind = message[0];
  if (!writer && (kind === ClientMessage.Key || kind === ClientMessage.Pointer))
    return false;
  if (kind === ClientMessage.Pointer) {
    if (message.readUInt16BE(2) > maximumPointerCoordinate)
      return false;
    if (message.readUInt16BE(4) > maximumPointerCoordinate)
      return false;
  }
  return true;
}

/** Distinguish incomplete requests from forbidden message types and excessive lengths. */
function messageSize(bytes: Buffer, stage: number, writer: boolean): number
{
  if (stage < clientSetupMessages)
    return stage === 0 ? protocolVersion.length : 1;

  const kind = bytes[0];
  if (kind === ClientMessage.PixelFormat)
    return 20;
  if (kind === ClientMessage.UpdateRequest)
    return 10;
  if (writer && kind === ClientMessage.Key)
    return 8;
  if (writer && kind === ClientMessage.Pointer)
    return 6;
  if (kind !== ClientMessage.SetEncodings)
    return refusedSize;
  if (bytes.length < 4)
    return incomplete;
  const count = bytes.readUInt16BE(2);
  return count > maximumEncodings ? refusedSize : 4 + count * 4;
}

/** Forward complete raw pictures and keep private Kasm notices off the browser connection. */
export function desktopStream(
  forward: (bytes: Buffer, setup: boolean) => void,
  refuse: () => void,
)
{
  let pending: Buffer = Buffer.alloc(0);
  let stage = 0;
  let refused = false;
  let width = 0;
  let height = 0;

  /** Discard the desktop buffer and stop forwarding after the first refusal. */
  function reject()
  {
    refused = true;
    pending = Buffer.alloc(0);
    refuse();
  }

  /** Remember the initial dimensions to check every subsequent rectangle. */
  function receive(bytes: Buffer)
  {
    if (refused)
      return;
    if (pending.length + bytes.length > maximumFrameBytes)
      return reject();
    pending = Buffer.concat([pending, bytes]);
    while (pending.length) {
      const size = serverMessageSize(pending, stage, width, height);
      if (size < 0)
        return reject();
      if (!size || pending.length < size)
        return;
      const message = pending.subarray(0, size);
      if (stage === desktopSetupMessages - 1) {
        width = message.readUInt16BE();
        height = message.readUInt16BE(2);
        const rawBytes = width * height * bytesPerPixel;
        if (!width || !height || rawBytes > maximumFrameBytes || message[4] !== 32)
          return reject();
      }
      const setup = stage < desktopSetupMessages;
      if (setup || message[0] === DesktopMessage.Update)
        forward(message, setup);
      pending = pending.subarray(size);
      if (stage < desktopSetupMessages)
        stage++;
    }
  }
  return receive;
}

/** Bound the desktop handshake and identify messages that can be skipped safely. */
function serverMessageSize(bytes: Buffer, stage: number, width: number, height: number): number
{
  if (stage === 0)
    return protocolVersion.length;
  if (stage === 1)
    return 1 + bytes[0]!;
  if (stage === 2)
    return 4;
  if (stage === desktopSetupMessages - 1) {
    if (bytes.length < 24)
      return incomplete;
    const nameBytes = bytes.readUInt32BE(20);
    return nameBytes > maximumNameBytes ? refusedSize : 24 + nameBytes;
  }
  if (isNotice(bytes[0])) {
    if (bytes.length < 5)
      return incomplete;
    const count = bytes.readUInt32BE(1);
    return count > maximumNoticeBytes ? refusedSize : 5 + count;
  }
  if (bytes[0] === DesktopMessage.Bell)
    return 1;
  // Never release a server clipboard message or an unsupported extension.
  if (bytes[0] !== DesktopMessage.Update)
    return refusedSize;
  return framebufferSize(bytes, width, height);
}

/** Accept only raw rectangles inside the display and the frame size limit. */
function framebufferSize(bytes: Buffer, width: number, height: number): number
{
  if (bytes.length < 4)
    return incomplete;
  const count = bytes.readUInt16BE(2);
  if (count > maximumRectangles)
    return refusedSize;
  let size = 4;
  for (let index = 0; index < count; index++) {
    if (bytes.length < size + 12)
      return incomplete;
    const rectangleWidth = bytes.readUInt16BE(size + 4);
    const rectangleHeight = bytes.readUInt16BE(size + 6);
    if (bytes.readInt32BE(size + 8) !== 0)
      return refusedSize;
    if (bytes.readUInt16BE(size) + rectangleWidth > width)
      return refusedSize;
    if (bytes.readUInt16BE(size + 2) + rectangleHeight > height)
      return refusedSize;
    size += 12 + rectangleWidth * rectangleHeight * bytesPerPixel;
    if (size > maximumFrameBytes)
      return refusedSize;
  }
  return size;
}

/** Put the colour channels in order before checking that they occupy distinct bytes. */
function compareOffsets(first: number, second: number)
{
  return first - second;
}

/** Require the supported colour depth, channel order and byte order for raw display. */
function validPixelFormat(bytes: Buffer): boolean
{
  if (bytes[4] !== 32 || bytes[5] !== 24 || bytes[6] !== 0 || bytes[7] !== 1)
    return false;
  const maximumChannel = 255;
  if (bytes.readUInt16BE(8) !== maximumChannel || bytes.readUInt16BE(10) !== maximumChannel ||
    bytes.readUInt16BE(12) !== maximumChannel)
    return false;
  const offsets = [...bytes.subarray(14, 17)];
  offsets.sort(compareOffsets);
  return offsets.join(',') === expectedChannelOffsets;
}

/** Check the pixel format whenever a client changes it after setup. */
function validDisplayMessage(stage: number, message: Buffer): boolean
{
  if (stage !== clientSetupMessages || message[0] !== ClientMessage.PixelFormat)
    return true;
  return validPixelFormat(message);
}
