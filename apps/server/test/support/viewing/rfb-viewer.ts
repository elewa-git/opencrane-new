/** @file Decode desktop pictures from a direct stream or the Server WebSocket. */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { Duplex } from 'node:stream';
import { WebSocket, type RawData } from 'ws';
import { until } from '@opencrane/authz/testing';

const protocolVersion = 'RFB 003.008\n';
const versionBytes = 12;
const securityNone = 1;
const securityAccepted = 0;
const shareDesktop = 1;
const initialisationBytes = 24;
const pixelFormatBytes = 20;
const bitsPerByte = 8;
const rectangleHeaderBytes = 12;
const rawEncoding = 0;
const updateRequest = 3;
const framebufferUpdate = 0;
const extensionMessages = new Set([253, 254]);
const desktopSize = [800, 600];
const disconnectedMessage = 'Viewer disconnected';

type Reader = ReturnType<typeof desktopChannel>;

/** Read the same binary protocol from a direct desktop stream or the Server WebSocket. */
function desktopChannel(socket: WebSocket | Duplex)
{
  let buffer: Buffer = Buffer.alloc(0);

  /** Carry bytes over the selected transport without adding framing to the desktop protocol. */
  function send(bytes: Buffer)
  {
    if (socket instanceof WebSocket)
      socket.send(bytes);
    else
      socket.write(bytes);
  }

  /** Keep only binary frames so lease notifications cannot corrupt a picture. */
  function receive(bytes: RawData, binary = true)
  {
    if (binary && Buffer.isBuffer(bytes))
      buffer = Buffer.concat([buffer, bytes]);
  }

  /** Read exactly one field, including when it arrives in several network messages. */
  async function take(count: number)
  {
    /** Stop waiting immediately if the desktop has disconnected. */
    function available()
    {
      const closed = socket instanceof WebSocket
        ? socket.readyState === socket.CLOSED
        : socket.destroyed;
      if (closed)
        throw new Error(disconnectedMessage);
      return buffer.length >= count;
    }

    await until(available);
    const field = buffer.subarray(0, count);
    buffer = buffer.subarray(count);
    return field;
  }

  if (socket instanceof WebSocket)
    socket.on('message', receive);
  else
    socket.on('data', receive);
  return { send, take };
}

/** Reply one byte at a time to check that the Server accepts a fragmented handshake. */
async function openDesktop({ send, take }: Reader)
{
  const version = await take(versionBytes);
  assert.equal(version.toString(), protocolVersion);
  for (const byte of Buffer.from(protocolVersion))
    send(Buffer.from([byte]));
  const count = await take(1);
  const securityTypes = await take(count.readUInt8());
  assert.ok(securityTypes.includes(securityNone));
  send(Buffer.from([securityNone]));
  const result = await take(4);
  assert.equal(result.readUInt32BE(), securityAccepted);
  send(Buffer.from([shareDesktop]));
}

/** Reuse the desktop's pixel format and request a raw, full-screen update. */
async function configureDesktop({ send, take }: Reader)
{
  const init = await take(initialisationBytes);
  const width = init.readUInt16BE();
  const height = init.readUInt16BE(2);
  const nameLength = init.readUInt32BE(20);
  await take(nameLength);
  assert.deepEqual([width, height], desktopSize);
  const format = Buffer.alloc(pixelFormatBytes);
  init.copy(format, 4, 4, pixelFormatBytes);
  const rawOnly = Buffer.from([2, 0, 0, 1, 0, 0, 0, 0]);
  const settings = Buffer.concat([format, rawOnly]);
  send(settings);

  const request = Buffer.alloc(10);
  request[0] = updateRequest;
  request.writeUInt16BE(width, 6);
  request.writeUInt16BE(height, 8);
  const bytesPerPixel = init.readUInt8(4) / bitsPerByte;
  return { request, bytesPerPixel };
}

/** Skip the two length-prefixed desktop extensions that can arrive before a picture. */
async function rectangleCount({ take }: Reader)
{
  let message = await take(1);
  while (extensionMessages.has(message.readUInt8())) {
    const length = await take(4);
    await take(length.readUInt32BE());
    message = await take(1);
  }
  assert.equal(message.readUInt8(), framebufferUpdate);
  const header = await take(3);
  return header.readUInt16BE(1);
}

/** Confirm the rectangle count and hash the actual pixels in wire order. */
async function readPicture(reader: Reader, bytesPerPixel: number)
{
  const rectangles = await rectangleCount(reader);
  const hash = createHash('sha256');
  let pixels = 0;
  for (let index = 0; index < rectangles; index++) {
    const rectangle = await reader.take(rectangleHeaderBytes);
    assert.equal(rectangle.readInt32BE(8), rawEncoding);
    const count = rectangle.readUInt16BE(4) * rectangle.readUInt16BE(6);
    pixels += count;
    const bytes = await reader.take(count * bytesPerPixel);
    hash.update(bytes);
  }
  return { pixels, hash: hash.digest('hex') };
}

/** Prove that a live desktop delivers a real picture after the handshake. */
export async function rfbViewer<T extends WebSocket | Duplex>(socket: T)
{
  const reader = desktopChannel(socket);
  if (socket instanceof WebSocket)
    await once(socket, 'open');
  await openDesktop(reader);
  const { request, bytesPerPixel } = await configureDesktop(reader);

  /** Ask for the full picture again so a test can compare the resulting pixels. */
  async function refresh()
  {
    reader.send(request);
    return readPicture(reader, bytesPerPixel);
  }

  const first = await refresh();
  return { socket, request, refresh, first };
}
