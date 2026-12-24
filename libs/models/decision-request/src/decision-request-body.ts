/** @file Bound private request bodies and check the caller is connected before a hold. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { losslessJson } from '@opencrane/events/lossless-json';

/** Limit a private command or personal reply to one mebibyte before decoding it. */
export const maxRequestBodyBytes = 1_048_576;

/** Refuse before holding money when the gateway or another client has hung up. */
export function requireConnectedClient(req: IncomingMessage, res: ServerResponse)
{
  if (req.socket.destroyed || res.destroyed) {
    throw new Error('Decision client disconnected');
  }
}

/** Reject oversized bodies before checking that the JSON can be read without losing data. */
export async function readBody(req: IncomingMessage, allowEmpty = false)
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
  const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  if (text || !allowEmpty)
    losslessJson(text);
  return text;
}
