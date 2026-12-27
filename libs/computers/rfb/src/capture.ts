/** @file Turn one complete Remote Framebuffer update into a PNG for the screenshot route. */

import type { Duplex } from 'node:stream';
import { crc32, deflateSync } from 'node:zlib';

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

const captureTimeoutMs = 10_000;
const maximumBufferedBytes = maximumFrameBytes + 65_536;
const maximumDimension = 4096;
const maximumExtensions = 64;
const colourBytes = 3;
const invalidProtocol = 'Desktop protocol';
const invalidAuthentication = 'Desktop authentication';
const captureLimit = 'Desktop capture limit';
const pngSignature = '89504e470d0a1a0a';

type ReadBytes = (count: number) => Promise<Buffer>;

/** Read one complete picture from an authenticated read-only connection and always close it. */
export async function captureDesktop(stream: Duplex)
{
  let buffer: Buffer = Buffer.alloc(0);
  let failure: Error | undefined;
  let wake: (() => void) | undefined;

  /** Wake a waiting read when the desktop connection fails. */
  function fail()
  {
    failure = new Error('Desktop capture unavailable');
    wake?.();
  }

  /** Stop the desktop if it takes too long or sends too much data. */
  function stop()
  {
    fail();
    stream.destroy();
  }

  /** Buffer partial frames up to the limit for one capture. */
  function data(bytes: Buffer)
  {
    if (buffer.length + bytes.length > maximumBufferedBytes) {
      stop();
      return;
    }
    buffer = Buffer.concat([buffer, bytes]);
    wake?.();
  }

  /** Wait until more bytes arrive or the connection ends. */
  function waitForData(resolve: () => void)
  {
    wake = resolve;
  }

  /** Consume one complete field and leave later bytes for the next read. */
  async function take(count: number)
  {
    if (count > maximumFrameBytes || count < 0)
      throw new Error(captureLimit);
    while (buffer.length < count) {
      if (failure)
        throw failure;
      await new Promise<void>(waitForData);
      wake = undefined;
    }
    const bytes = buffer.subarray(0, count);
    buffer = buffer.subarray(count);
    return bytes;
  }

  stream.on('data', data);
  stream.on('error', fail);
  stream.on('close', fail);
  stream.on('end', fail);
  const timer = setTimeout(stop, captureTimeoutMs);
  try {
    const version = await take(protocolVersion.length);
    if (version.toString() !== protocolVersion)
      throw new Error(invalidProtocol);
    stream.write(Buffer.from(protocolVersion));

    const count = await take(1);
    const securityCount = count[0]!;
    if (!securityCount)
      throw new Error(invalidAuthentication);
    const securityTypes = await take(securityCount);
    if (!securityTypes.includes(1))
      throw new Error(invalidAuthentication);
    stream.write(Buffer.from([1]));
    const result = await take(4);
    if (result.readUInt32BE() !== 0)
      throw new Error(invalidAuthentication);
    stream.write(Buffer.from([1]));

    const init = await take(24);
    const width = init.readUInt16BE();
    const height = init.readUInt16BE(2);
    checkDimensions(width, height, init);
    await take(init.readUInt32BE(20));
    requestPicture(stream, width, height);
    const pixels = await framebuffer(take, width, height);
    return { bytes: png(width, height, pixels), width, height, capturedAt: new Date().toISOString() };
  } finally {
    clearTimeout(timer);
    stream.off('data', data);
    stream.destroy();
  }
}

/** Bound the frame and display name before reserving space for a picture. */
function checkDimensions(width: number, height: number, init: Buffer)
{
  if (!width || !height || width > maximumDimension || height > maximumDimension)
    throw new Error(captureLimit);
  if (width * height * bytesPerPixel > maximumFrameBytes || init.readUInt32BE(20) > maximumNameBytes)
    throw new Error(captureLimit);
}

/** Ask for one full picture with little-endian RGB pixels and no extension encodings. */
function requestPicture(stream: Duplex, width: number, height: number)
{
  const format = Buffer.from([
    ClientMessage.PixelFormat, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 0, 8, 16, 0, 0, 0,
  ]);
  stream.write(format);
  stream.write(rawEncodingRequest());
  const request = Buffer.alloc(10);
  request[0] = ClientMessage.UpdateRequest;
  request.writeUInt16BE(width, 6);
  request.writeUInt16BE(height, 8);
  stream.write(request);
}

/** Combine the raw rectangles and reject any frame that leaves pixels missing. */
async function framebuffer(take: ReadBytes, width: number, height: number)
{
  let message = await take(1);
  for (let extensions = 0; message[0] !== DesktopMessage.Update; extensions++) {
    const type = message[0];
    if (extensions >= maximumExtensions || (type !== DesktopMessage.Bell && !isNotice(type)))
      throw new Error(invalidProtocol);
    if (type !== DesktopMessage.Bell) {
      const length = await take(4);
      const size = length.readUInt32BE();
      if (size > maximumNoticeBytes)
        throw new Error(captureLimit);
      await take(size);
    }
    message = await take(1);
  }
  const header = await take(3);
  const rectangles = header.readUInt16BE(1);
  if (!rectangles || rectangles > maximumRectangles)
    throw new Error(captureLimit);

  const pixels = Buffer.alloc(width * height * colourBytes);
  const covered = new Uint8Array(width * height);
  let total = 0;
  for (let index = 0; index < rectangles; index++) {
    const rectangle = await take(12);
    const left = rectangle.readUInt16BE();
    const top = rectangle.readUInt16BE(2);
    const columns = rectangle.readUInt16BE(4);
    const rows = rectangle.readUInt16BE(6);
    const size = columns * rows * bytesPerPixel;
    total += size;
    checkRectangle(rectangle, width, height, total);
    const raw = await take(size);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const target = (top + row) * width + left + column;
        const source = (row * columns + column) * bytesPerPixel;
        raw.copy(pixels, target * colourBytes, source, source + colourBytes);
        covered[target] = 1;
      }
    }
  }
  if (covered.includes(0))
    throw new Error('Incomplete desktop capture');
  return pixels;
}

/** Reject unsupported encodings or rectangles outside the permitted frame. */
function checkRectangle(rectangle: Buffer, width: number, height: number, total: number)
{
  const columns = rectangle.readUInt16BE(4);
  const rows = rectangle.readUInt16BE(6);
  if (!columns || !rows)
    throw new Error(captureLimit);
  if (rectangle.readUInt16BE() + columns > width || rectangle.readUInt16BE(2) + rows > height)
    throw new Error(captureLimit);
  if (rectangle.readInt32BE(8) !== 0 || total > maximumFrameBytes)
    throw new Error(captureLimit);
}

/** Include the length and checksum required for each PNG block. */
function chunk(type: string, bytes: Buffer)
{
  const name = Buffer.from(type);
  const size = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, bytes])));
  return Buffer.concat([size, name, bytes, checksum]);
}

/** Encode the checked pixels as a true-colour PNG for the upload checks. */
function png(width: number, height: number, pixels: Buffer)
{
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;

  // Leave a zero byte before each row to select the PNG filter that keeps the pixels unchanged.
  const rowSize = width * colourBytes;
  const rows = Buffer.alloc(height * (rowSize + 1));
  for (let row = 0; row < height; row++)
    pixels.copy(rows, row * (rowSize + 1) + 1, row * rowSize, (row + 1) * rowSize);
  const signature = Buffer.from(pngSignature, 'hex');
  const dimensions = chunk('IHDR', header);
  const image = chunk('IDAT', deflateSync(rows));
  const end = chunk('IEND', Buffer.alloc(0));
  return Buffer.concat([signature, dimensions, image, end]);
}
