// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Jente Rosseel
/** Apply the same byte limit to a provider reply before decoding JSON or reading events. */
export async function readResponseText(response: Response, maximumBytes: number) {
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
    return Buffer.concat(chunks).toString();
  } finally {
    await reader.cancel();
  }
}

/** Reject oversized replies before parsing any provider data. */
export async function readResponse(response: Response, maximumBytes = 32768): Promise<unknown> {
  const text = await readResponseText(response, maximumBytes);
  return JSON.parse(text) as unknown;
}

/** Accept only complete, non-empty base64 tokens within the byte limit. */
export function decodeToken(encoded: string) {
  const token = Buffer.from(encoded, 'base64');
  if (token.length === 0 || token.length > 8192 || token.toString('base64') !== encoded) {
    return undefined;
  }
  return token;
}

/** Require every expected label or annotation on the stored object. */
export function matchesMetadata(actual: Record<string, string>, expected: Record<string, string>) {
  for (const [key, value] of Object.entries(expected)) {
    if (actual[key] !== value) {
      return false;
    }
  }
  return true;
}
