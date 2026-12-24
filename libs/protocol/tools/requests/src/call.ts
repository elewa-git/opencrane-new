/** @file Check the agent's tool call before a decision can use the request or turn details. */
import { z } from 'zod';

import { losslessJson } from '@opencrane/events/lossless-json';
import { JsonKind, type JsonValue } from '@opencrane/events/lossless-json.types';
import { isToolCallText } from '@opencrane/events/tool-call';

import { jsonRpcVersion, requestIdSchema } from './request.ts';

/** Require the protocol version agreed with the installed client. */
export const version = '2026-07-28';
const boundedText = z.string().max(200);
const clientInfoSchema = z.object({
  name: boundedText, version: boundedText, title: boundedText.optional(),
}).strict();
/** Limit the number of entries supplied by a client. */
function boundedMetadataEntries(value: Record<string, unknown>) {
  return Object.keys(value).length <= 32;
}
/** Keep a small entry count from concealing an oversized capabilities object. */
function boundedCapabilities(value: Record<string, unknown>) {
  return boundedMetadataEntries(value) && JSON.stringify(value).length <= 16_384;
}
/** Check the client and turn details carried with a call or discovery request. */
export const metadataSchema = z.object({
  'io.modelcontextprotocol/protocolVersion': z.literal(version),
  'io.modelcontextprotocol/clientCapabilities':
    z.record(z.string(), z.unknown()).refine(boundedCapabilities),
  'io.modelcontextprotocol/clientInfo': clientInfoSchema.optional(),
  threadId: boundedText.min(1),
  callId: z.string().refine(isToolCallText),
  sessionId: boundedText.min(1).optional(),
  windowId: z.string().min(1).max(402).optional(),
  itemId: boundedText.min(1).optional(),
  progressToken: z.union([z.int(), boundedText]).optional(),
  'x-codex-turn-metadata': z.record(z.string().max(200),
    z.union([z.string().max(2000), z.number(), z.boolean()])).refine(boundedMetadataEntries).optional(),
}).strict();
/** Match tool calls to one request and require named arguments. */
export const callSchema = z.object({
  jsonrpc: z.literal(jsonRpcVersion),
  id: requestIdSchema,
  method: z.literal('tools/call'),
  params: z.object({
    name: boundedText.min(1),
    arguments: z.record(z.string(), z.unknown()),
    _meta: metadataSchema,
  }).strict(),
}).strict();

/** Decode numeric tokens for validation while retaining the original tree for approval. */
export function plain(node: JsonValue): z.core.util.JSONType {
  if (node.kind === JsonKind.Number) {
    return Number(node.canonical);
  }
  if (node.value instanceof Map) {
    const entries = [...node.value];
    const values = entries.map(plainEntry);
    return Object.fromEntries(values);
  }
  if (Array.isArray(node.value)) {
    return node.value.map(plain);
  }
  return node.value;
}

/** Preserve each field name while converting its value to ordinary JSON. */
function plainEntry([name, node]: [string, JsonValue]): [string, z.core.util.JSONType] {
  return [name, plain(node)];
}

/** Retain the exact argument bytes alongside the checked call. */
export function parseMcpCall(body: string) {
  const parsed = losslessJson(body);
  if (!(parsed.value instanceof Map) || parsed.value.get('jsonrpc')?.kind !== JsonKind.String) {
    throw new Error('JSON-RPC object required');
  }
  // Convert numbers for schema checks while keeping argument number text for approval binding.
  const call = callSchema.parse(plain(parsed));
  const params = parsed.value.get('params');
  const args = params?.value instanceof Map ? params.value.get('arguments') : undefined;
  if (!(params?.value instanceof Map) || params.value.get('name')?.kind !== JsonKind.String) {
    throw new Error('Tool name must be a string');
  }
  if (!args || !(args.value instanceof Map)) {
    throw new Error('Object arguments required');
  }
  return { call, args };
}

/** Reject a mismatch between the request, optional metadata and signed thread. */
export function requireMcpThread(call: ReturnType<typeof parseMcpCall>['call'], thread: string) {
  // Check both request thread references against the signed turn before reading tool policy.
  const metadata = call.params._meta;
  const metadataThread = metadata['x-codex-turn-metadata']?.['thread_id'];
  if (metadata.threadId !== thread) {
    throw new Error('MCP thread refused');
  }
  if (metadataThread !== undefined && metadataThread !== thread) {
    throw new Error('MCP metadata thread refused');
  }
}
