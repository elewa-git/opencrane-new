/** @file Check the agent's tool call before a decision can use the request or turn details. */
import { z } from 'zod';

import { losslessJson } from '@opencrane/events/lossless-json';
import { JsonKind, type JsonValue } from '@opencrane/events/lossless-json.types';
import { isToolCallText } from '@opencrane/events/tool-call';

import { jsonRpcVersion, requestIdSchema } from './request.ts';

/** Require the protocol version agreed with the installed client. */
export const toolProtocolVersion = '2026-07-28';

/** Separate calls from discovery and list requests on the same tool connection. */
export const toolCallMethod = 'tools/call';

const maximumLabelLength = 200;
const maximumWindowLength = 402;
const maximumTurnValueLength = 2_000;
const maximumFields = 32;
const maximumCapabilitiesLength = 16_384;
const text = z.string();
const boundedText = text.max(maximumLabelLength);
const identifier = boundedText.min(1);
const nonEmpty = text.min(1);
const windowId = nonEmpty.max(maximumWindowLength);
const progressToken = z.union([z.int(), boundedText]);
const decodedNumber = z.union([z.number(), z.literal([Infinity, -Infinity])]);
const decodedValue = z.lazy(decodedField);
const fields = z.record(text, decodedValue);
const turnValue = z.union([text.max(maximumTurnValueLength), z.number(), z.boolean()]);
const turnFields = z.record(boundedText, turnValue);
const turnMetadata = turnFields.refine(boundedMetadataEntries);

const clientInfoSchema = z.strictObject({
  name: boundedText,
  version: boundedText,
  title: boundedText.optional(),
});

/**
 * Validate nested fields after the lossless reader has checked every numeric token.
 * Valid exponents can overflow during decoding. Approval uses the original number text.
 */
function decodedField(): z.ZodType<z.core.util.JSONType>
{
  return z.union([text, decodedNumber, z.boolean(), z.null(), z.array(decodedValue), fields]);
}

/** Limit the number of entries supplied by a client. */
function boundedMetadataEntries(value: Record<string, z.core.util.JSONType>): boolean
{
  return Object.keys(value).length <= maximumFields;
}

/** Keep a small entry count from concealing an oversized capabilities object. */
function boundedCapabilities(value: Record<string, z.core.util.JSONType>): boolean
{
  if (!boundedMetadataEntries(value))
    return false;
  const encoded = JSON.stringify(value);
  return encoded.length <= maximumCapabilitiesLength;
}

/** Check the client and turn details carried with a call or discovery request. */
export const metadataSchema = z.strictObject({
  'io.modelcontextprotocol/protocolVersion': z.literal(toolProtocolVersion),
  'io.modelcontextprotocol/clientCapabilities': fields.refine(boundedCapabilities),
  'io.modelcontextprotocol/clientInfo': clientInfoSchema.optional(),
  threadId: identifier,
  callId: text.refine(isToolCallText),
  sessionId: identifier.optional(),
  windowId: windowId.optional(),
  itemId: identifier.optional(),
  progressToken: progressToken.optional(),
  'x-codex-turn-metadata': turnMetadata.optional(),
});

/** Match tool calls to one request and require named arguments. */
export const callSchema = z.strictObject({
  jsonrpc: z.literal(jsonRpcVersion),
  id: requestIdSchema,
  method: z.literal(toolCallMethod),
  params: z.strictObject({
    name: identifier,
    arguments: fields,
    _meta: metadataSchema,
  }),
});

/** Decode numeric tokens for validation while retaining the original tree for approval. */
export function decodedJson(node: JsonValue): z.core.util.JSONType
{
  if (node.kind === JsonKind.Number) {
    return Number(node.canonical);
  }
  if (node.value instanceof Map) {
    const entries = [...node.value];
    const values = entries.map(plainEntry);
    return Object.fromEntries(values);
  }
  if (Array.isArray(node.value)) {
    return node.value.map(decodedJson);
  }
  return node.value;
}

/** Preserve each field name while converting its value to ordinary JSON. */
function plainEntry([name, node]: [string, JsonValue]): [string, z.core.util.JSONType]
{
  return [name, decodedJson(node)];
}

/** Retain the exact argument number text alongside the checked call. */
export function parseMcpCall(body: string)
{
  const parsed = losslessJson(body);
  if (!(parsed.value instanceof Map) || parsed.value.get('jsonrpc')?.kind !== JsonKind.String) {
    throw new Error('JSON-RPC object required');
  }
  // Convert numbers for schema checks while keeping argument number text for approval binding.
  const call = callSchema.parse(decodedJson(parsed));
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
export function requireMcpThread(call: ReturnType<typeof parseMcpCall>['call'], thread: string)
{
  const metadata = call.params._meta;
  const metadataThread = metadata['x-codex-turn-metadata']?.['thread_id'];
  if (metadata.threadId !== thread) {
    throw new Error('MCP thread refused');
  }
  if (metadataThread !== undefined && metadataThread !== thread) {
    throw new Error('MCP metadata thread refused');
  }
}
