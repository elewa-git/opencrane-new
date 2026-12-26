/** @file Bound private request bodies and check the caller is connected before a hold. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { losslessJson } from '@opencrane/events-json';

/** Limit a private command or personal reply to one mebibyte before decoding it. */
export const maxRequestBodyBytes = 1_048_576;

/** Refuse before holding money when the gateway or another client has hung up. */
export function requireConnectedClient(req: IncomingMessage, res: ServerResponse)
{
  if (req.socket.destroyed || res.destroyed) {
    throw new Error('Decision client disconnected');
  }
}

/** Collect the original chunks once and count bytes before any UTF-8 conversion. */
async function boundedBytes(req: IncomingMessage)
{
  const chunks: Buffer[] = [];
  let length = 0;
  // Node can return strings when an encoding was set. Count only the original bytes.
  const input: AsyncIterable<Buffer | string, void, void> = req;
  for await (const bytes of input)
  {
    if (!Buffer.isBuffer(bytes))
      throw new Error('Invalid request');
    length += bytes.length;
    if (length > maxRequestBodyBytes)
      throw new Error('Request too large');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

/** Reject malformed text and ambiguous JSON before a route can inspect the command. */
function checkedText(bytes: Buffer, allowEmpty: boolean, keepByteOrderMark: boolean)
{
  // Decoding with ignoreBOM keeps a leading mark visible so JSON rejects it.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: keepByteOrderMark });
  const text = decoder.decode(bytes);
  if (text || !allowEmpty)
    losslessJson(text);
  return text;
}

/** Preserve the existing text decoder for routes that verify the command locally. */
export async function readBody(req: IncomingMessage, allowEmpty = false)
{
  const bytes = await boundedBytes(req);
  return checkedText(bytes, allowEmpty, false);
}

/** Forward the exact bytes only if they contain one JSON value without a leading marker. */
export async function readSignedBytes(req: IncomingMessage)
{
  const bytes = await boundedBytes(req);
  checkedText(bytes, false, true);
  return bytes;
}
