/** @file Check desktop messages against independent RFB byte sequences. */

import { rejects } from 'node:assert/strict';
import { Duplex, PassThrough } from 'node:stream';
import { inflateSync } from 'node:zlib';
import { assert, it } from 'vitest';

import { captureDesktop } from '../src/capture.ts';
import { desktopStream, viewerStream } from '../src/rfb.ts';

const greeting = Buffer.from('RFB 003.008\n');
const setup = Buffer.concat([greeting, Buffer.from([1, 1])]);
const rawOnly = Buffer.from([2, 0, 0, 1, 0, 0, 0, 0]);

/** Keep the server handshake separate from the two pixels in the first update. */
function desktopHeader()
{
  const header = Buffer.alloc(24);
  header.writeUInt16BE(2);
  header.writeUInt16BE(1, 2);
  header[4] = 32;
  const accepted = Buffer.from([1, 1, 0, 0, 0, 0]);
  return Buffer.concat([greeting, accepted, header]);
}

/** One red pixel and one blue pixel, both sent as four raw bytes. */
function desktopFrame()
{
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 0, 0, 2, 0, 1, 0, 0, 0, 0]);
  const pixels = Buffer.from([255, 0, 0, 0, 0, 0, 255, 0]);
  return Buffer.concat([header, pixels]);
}

function fragmentedInput()
{
  const messages: Buffer[] = [];
  let refusals = 0;
  function receive(bytes: Buffer)
  {
    messages.push(bytes);
  }
  function refuse()
  {
    refusals++;
  }

  const send = viewerStream(receive, refuse);
  const encodings = Buffer.from([2, 0, 0, 1, 255, 255, 254, 204]);
  const packet = Buffer.concat([setup, encodings]);
  for (const byte of packet)
    send(Buffer.from([byte]));

  assert.deepEqual(messages, [greeting, Buffer.from([1]), Buffer.from([1]), rawOnly]);
  send(Buffer.from([4]));
  send(Buffer.from([1, 0, 0, 0, 0, 0, 65]));
  send(rawOnly);
  assert.equal(refusals, 1);
  assert.lengthOf(messages, 4);
}
it('limits a split encoding request to raw pixels and stops at the first key', fragmentedInput);

function partialOutput()
{
  const pictures: Buffer[] = [];
  let refused = false;
  function receive(bytes: Buffer, handshake: boolean)
  {
    if (!handshake)
      pictures.push(bytes);
  }
  function refuse()
  {
    refused = true;
  }

  const deliver = desktopStream(receive, refuse);
  const notice = Buffer.from([253, 0, 0, 0, 1, 55]);
  const update = desktopFrame();
  const prefix = update.subarray(0, -1);
  deliver(Buffer.concat([desktopHeader(), notice, prefix]));
  assert.isEmpty(pictures);
  deliver(update.subarray(-1));
  assert.deepEqual(pictures, [update]);
  assert.isFalse(refused);
  deliver(Buffer.from([3]));
  assert.isTrue(refused);
  assert.lengthOf(pictures, 1);
}
it('waits for the final pixel, skips a notice and refuses the clipboard', partialOutput);

/** Record each message that the screenshot client sends to the desktop. */
function captureSession(update: Buffer)
{
  const readable = new PassThrough();
  const writable = new PassThrough();
  const requests: Buffer[] = [];
  function record(bytes: Buffer)
  {
    requests.push(bytes);
  }
  writable.on('data', record);
  const stream = Duplex.from({ readable, writable });
  readable.write(desktopHeader());
  readable.write(update);
  return { stream, requests };
}

async function completeCapture()
{
  const { stream, requests } = captureSession(desktopFrame());
  const picture = await captureDesktop(stream);
  assert.deepEqual(requests[0], greeting);
  assert.deepEqual(requests[4], rawOnly);
  assert.deepEqual(requests[5], Buffer.from([3, 0, 0, 0, 0, 0, 0, 2, 0, 1]));
  assert.equal(picture.width, 2);
  assert.equal(picture.height, 1);
  const length = picture.bytes.readUInt32BE(33);
  const compressed = picture.bytes.subarray(41, 41 + length);
  const row = inflateSync(compressed);
  assert.deepEqual(row, Buffer.from([0, 255, 0, 0, 0, 0, 255]));
  assert.isTrue(stream.destroyed);
}
it('requests raw pixels, returns one complete PNG and closes the stream', completeCapture);

async function incompleteCapture()
{
  const frame = desktopFrame();
  frame.writeUInt16BE(1, 8);
  const { stream } = captureSession(frame);
  const capture = captureDesktop(stream);
  await rejects(capture, /Incomplete desktop capture/u);
  assert.isTrue(stream.destroyed);
}
it('refuses an update missing a pixel and closes the stream', incompleteCapture);
