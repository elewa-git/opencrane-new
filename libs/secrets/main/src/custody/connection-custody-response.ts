// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Jente Rosseel
/** @file Limit private reply bodies and return only the data each caller has checked. */

import type { z } from 'zod';

import { messageJsonSchema } from '@opencrane/protocol-json';

/** Bound a single credential or provider error reply unless its protocol sets a different limit. */
const defaultReplyBytes = 32_768;

/** Reject empty or oversized decoded credentials even when the encoded text is valid. */
const maximumTokenBytes = 8_192;

/** Apply the same byte limit to a provider reply before decoding JSON or reading events. */
export async function readResponseText(response: Response, maximumBytes: number)
{
  if (!response.body) {
    throw new Error('Connection custody response invalid');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      size += chunk.value.length;
      if (size > maximumBytes) {
        throw new Error('Connection custody response too large');
      }
      chunks.push(chunk.value);
    }
    const body = Buffer.concat(chunks);
    return body.toString();
  } finally {
    await reader.cancel();
  }
}

/** Check the byte limit before decoding JSON and let the caller validate the entire document. */
export async function readResponse<Reply>(
  response: Response,
  validate: (document: z.core.util.JSONType) => Reply,
  maximumBytes = defaultReplyBytes,
): Promise<Reply>
{
  const text = await readResponseText(response, maximumBytes);
  const document = messageJsonSchema.parse(JSON.parse(text));
  return validate(document);
}

/** Accept only complete, non-empty base64 tokens within the byte limit. */
export function decodeToken(encoded: string)
{
  const token = Buffer.from(encoded, 'base64');
  if (token.length === 0 || token.length > maximumTokenBytes || token.toString('base64') !== encoded) {
    return undefined;
  }
  return token;
}

/** Require every expected label or annotation on the stored object. */
export function matchesMetadata(actual: Record<string, string>, expected: Record<string, string>)
{
  for (const [key, value] of Object.entries(expected)) {
    if (actual[key] !== value) {
      return false;
    }
  }
  return true;
}
