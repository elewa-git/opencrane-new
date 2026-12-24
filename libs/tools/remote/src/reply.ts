/** @file Decide which bytes of a remote tool response the computer may receive. */
import { z } from 'zod';

import { losslessJson } from '@opencrane/events/lossless-json';
import { JsonKind, type JsonValue } from '@opencrane/events/lossless-json.types';
import { credentialPatterns, containsCredentialText } from '@opencrane/secrets/credential-patterns';
import { jsonRpcVersion, requestIdSchema } from '@opencrane/protocol-tools-requests/request';

const errorData = z.json();
const remoteErrorSchema = z.strictObject({
  code: z.int(),
  message: z.string(),
  data: errorData.optional(),
});

const unavailable = 'Remote reply unavailable';
const safeError = { code: -32603, message: 'Remote tool error' } as const;
const replyFieldCount = 3;
const decoderOptions = { fatal: true };
const textBlockField = 'text';

/** Collect decoded strings to check for fragments split across fields. */
function collectStringValues(value: JsonValue, values: string[]): void
{
  if (value.value instanceof Map) {
    for (const nested of value.value.values())
    {
      collectStringValues(nested, values);
    }
    return;
  }
  if (Array.isArray(value.value)) {
    for (const nested of value.value)
    {
      collectStringValues(nested, values);
    }
    return;
  }
  if (value.kind === JsonKind.String && typeof value.value === 'string') {
    values.push(value.value);
  }
}

/** Check text blocks in the order a reader would join them. */
function collectTextBlocks(value: JsonValue, values: string[]): void
{
  if (value.value instanceof Map) {
    for (const [key, nested] of value.value) {
      if (key === textBlockField && nested.kind === JsonKind.String &&
          typeof nested.value === 'string') {
        values.push(nested.value);
      } else {
        collectTextBlocks(nested, values);
      }
    }
    return;
  }
  if (Array.isArray(value.value)) {
    for (const nested of value.value)
    {
      collectTextBlocks(nested, values);
    }
  }
}

/** Look for a copied credential in object keys as well as values. */
function containsCredential(value: JsonValue, patterns: string[]): boolean
{
  if (value.value instanceof Map) {
    for (const [key, nested] of value.value) {
      if (containsCredentialText(key, patterns) || containsCredential(nested, patterns)) {
        return true;
      }
    }
    return false;
  }
  if (Array.isArray(value.value)) {
    for (const nested of value.value) {
      if (containsCredential(nested, patterns))
      {
        return true;
      }
    }
    return false;
  }
  return typeof value.value === 'string' && containsCredentialText(value.value, patterns);
}

/** Keep the request ID only if it cannot reveal the credential. */
function safeRemoteError(sent: Map<string, JsonValue>, material: string | undefined): Buffer
{
  const originalId = sent.get('id')!;
  const patterns = credentialPatterns(material);
  let requestId: z.infer<typeof requestIdSchema> | null = null;
  // Keep a credential-bearing request id out of the refusal too.
  if (!containsCredential(originalId, patterns)) {
    requestId = requestIdSchema.parse(JSON.parse(originalId.canonical));
  }
  const safeReply = { jsonrpc: jsonRpcVersion, id: requestId, error: safeError };
  return Buffer.from(JSON.stringify(safeReply));
}

/** Check the response body and its content type before releasing any bytes. */
function replyContainsCredential(reply: JsonValue, contentType: string,
  material: string | undefined): boolean
{
  const patterns = credentialPatterns(material);
  const values: string[] = [];
  const textBlocks: string[] = [];
  collectStringValues(reply, values);
  collectTextBlocks(reply, textBlocks);
  return containsCredential(reply, patterns) ||
    containsCredentialText(values.join(''), patterns) ||
    containsCredentialText(values.join(' '), patterns) ||
    containsCredentialText(textBlocks.join(''), patterns) ||
    containsCredentialText(textBlocks.join(' '), patterns) ||
    containsCredentialText(reply.canonical, patterns) ||
    containsCredentialText(contentType, patterns);
}

/** Match the response to this request and withhold unsafe content from the computer. */
export function requireRemoteReply(data: Buffer, contentType: string, raw: string,
  material?: string): Buffer
{
  const decoder = new TextDecoder('utf-8', decoderOptions);
  const text = decoder.decode(data);
  const parsedReply = losslessJson(text);
  const reply = parsedReply.value;
  const sent = losslessJson(raw).value;
  if (!(reply instanceof Map) || !(sent instanceof Map) ||
      reply.size !== replyFieldCount || reply.get('jsonrpc')?.value !== jsonRpcVersion ||
      reply.get('id')?.canonical !== sent.get('id')?.canonical) {
    throw new Error(unavailable);
  }
  const result = reply.get('result');
  const error = reply.get('error');
  if (Boolean(result) === Boolean(error) ||
      (result ?? error)?.kind !== JsonKind.Object) {
    throw new Error(unavailable);
  }
  // Check decoded JSON values and keys before any upstream text reaches the computer.
  if (replyContainsCredential(parsedReply, contentType, material)) {
    return safeRemoteError(sent, material);
  }
  if (error) {
    remoteErrorSchema.parse(JSON.parse(error.canonical));
    // Return fixed error fields because the remote server may copy our bearer into them.
    return safeRemoteError(sent, material);
  }
  return data;
}
