/** @file Check local MCP messages and translate gateway refusals for the original caller. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { json } from '../../codex/http.ts';
import { jsonObject } from '../../json/message.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';

/** Use the JSON-RPC version accepted by the local tool client. */
export const rpcVersion = '2.0';
const approvalRequested = 'approval_requested';
const textContent = 'text';
/** Allow only discovery, listing and single tool invocation. */
export const McpMethod = {
  /** Describe the stateless protocol supported by the local server. */
  Discover: 'server/discover',
  /** List only the tools offered to the current turn. */
  List: 'tools/list',
  /** Ask the gateway to run a named tool. */
  Call: 'tools/call',
} as const;
const supportedMethods = new Set<string>(Object.values(McpMethod));
/** Require the same MCP version on the header and message metadata. */
export const VERSION = '2026-07-28';
const maximumReasonLength = 500;
/** Bound both request and response bodies before parsing them. */
export const MAX_REQUEST_BYTES = 1024 * 1024;

/** Reject stateful requests on the stateless tool connection. */
export function requireStateless(incoming: IncomingMessage, method: JsonValue | undefined,
  metadata: JsonObject)
{
  if (incoming.method !== 'POST' || incoming.headers['mcp-session-id'] !== undefined
    || incoming.headers['mcp-protocol-version'] !== VERSION
    || metadata['io.modelcontextprotocol/protocolVersion'] !== VERSION
    || incoming.headers['mcp-method'] !== method
    || typeof method !== 'string' || !supportedMethods.has(method)) {
    throw new Error('Invalid MCP request');
  }
}

/** Read the bounded request and validate its message shape. */
export async function readRequest(incoming: IncomingMessage)
{
  const chunks: Buffer[] = [];
  let length = 0;
  const stream: AsyncIterable<Uint8Array | string> = incoming;
  for await (const chunk of stream) {
    if (!Buffer.isBuffer(chunk))
      throw new Error('Expected bytes');
    length += chunk.length;
    if (length > MAX_REQUEST_BYTES)
      throw new Error('MCP request too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks);
  const text = raw.toString('utf8');
  const call = jsonObject(JSON.parse(text));
  const id = call['id'];
  if (call['jsonrpc'] !== rpcVersion || id === undefined)
    throw new Error('Expected JSON-RPC request');
  return { call, id, raw };
}

/** Reply to the original tool invocation with an error. */
export function toolError(response: ServerResponse, id: JsonValue, text: string)
{
  if (response.destroyed || response.writableEnded || response.headersSent)
    return;
  const result = { content: [{ type: textContent, text }], isError: true };
  json(response, { jsonrpc: rpcVersion, id, result });
}

/** Choose a safe refusal message for Codex. */
export function refusalText(raw: Buffer)
{
  try {
    const text = raw.toString('utf8');
    const body = jsonObject(JSON.parse(text));
    const reason = body['reason'] ?? body['error'];
    if (typeof reason === 'string' && reason.length <= maximumReasonLength) {
      return `OpenCrane refused this tool call (${reason}). Nothing was sent to the tool.`;
    }
  } catch {
    // Keep an unreadable refusal distinct from a confirmed tool result.
  }
  return 'OpenCrane refused this tool call. Nothing was sent to the tool.';
}

/** Read the approval identity from a request for confirmation. */
export function requestedApproval(status: number | undefined, bytes: Buffer)
{
  if (status !== 403)
    return undefined;
  try {
    const text = bytes.toString('utf8');
    const body = jsonObject(JSON.parse(text));
    const approvalId = body['approvalId'];
    if (body['reason'] === approvalRequested && typeof approvalId === 'string'
      && /^[a-f0-9]{64}$/u.test(approvalId))
      return approvalId;
  } catch {
    // Refuse unreadable decisions without keeping a call open.
  }
  return undefined;
}
