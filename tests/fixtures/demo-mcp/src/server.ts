/** @file Check MCP requests before they reach the synthetic quote or account tools. */

import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';

import { losslessJson } from '@opencrane/events/lossless-json';
import { isToolCallText } from '@opencrane/events-tools-calls/text';

import { credentialFixture } from './credential-tools.ts';
import { DemoFailure, type DemoCredentials, type DemoTls } from './demo.types.ts';
import { catalogue, createFixture, discovery, protocolVersion } from './tools.ts';

const jsonRpc = '2.0';
const methods = {
  Discover: 'server/discover',
  List: 'tools/list',
  Call: 'tools/call',
} as const;
const invalidParameters = -32602;
const invalidMessage = -32600;
const limits = {
  bodyBytes: 16 * 1024,
  requestMs: 15_000,
  metadataEntries: 32,
  capabilityCharacters: 16_384,
  textCharacters: 200,
  windowCharacters: 402,
  turnCharacters: 2_000,
} as const;

/** Bound the number of top-level client capabilities and turn details. */
function boundedEntries(value: Record<string, z.infer<z.ZodJSONSchema>>)
{
  return Object.keys(value).length <= limits.metadataEntries;
}

/** Clients may advertise nested capabilities. Bound their total size as well. */
function boundedCapabilities(value: Record<string, z.infer<z.ZodJSONSchema>>)
{
  return boundedEntries(value) && JSON.stringify(value).length <= limits.capabilityCharacters;
}

const boundedText = z.string().max(limits.textCharacters);
const metadata = z.strictObject({
  'io.modelcontextprotocol/protocolVersion': z.literal(protocolVersion),
  'io.modelcontextprotocol/clientCapabilities':
    z.record(z.string(), z.json()).refine(boundedCapabilities).optional(),
  'io.modelcontextprotocol/clientInfo': z.strictObject({
    name: boundedText,
    version: boundedText,
    title: boundedText.optional(),
  }).optional(),
  threadId: boundedText.min(1).optional(),
  callId: z.string().refine(isToolCallText).optional(),
  sessionId: boundedText.min(1).optional(),
  windowId: z.string().min(1).max(limits.windowCharacters).optional(),
  itemId: boundedText.min(1).optional(),
  progressToken: z.union([z.int(), boundedText]).optional(),
  'x-codex-turn-metadata': z.record(
    boundedText,
    z.union([z.string().max(limits.turnCharacters), z.number(), z.boolean()]),
  ).refine(boundedEntries).optional(),
});
const identifier = z.object({ id: z.union([boundedText, z.int()]) });
const requestSchema = z.strictObject({
  jsonrpc: z.literal(jsonRpc),
  id: identifier.shape.id,
  method: z.enum(methods),
  params: z.strictObject({
    _meta: metadata,
    name: z.string().optional(),
    arguments: z.json().optional(),
  }),
});

// On an invalid request keep only a valid id so the caller can recognise the refusal.
const envelope = z.union([requestSchema, identifier]);
type RequestBody = z.infer<typeof envelope> | null;
type RequestHeaders = FastifyRequest['headers'];

/** Build a test server with synthetic tools so callers can exercise MCP without live accounts. */
export function createDemoServer(https?: DemoTls, credentials?: DemoCredentials)
{
  const transport = https === undefined ? {} : { https };
  const server = Fastify({
    ...transport,
    bodyLimit: limits.bodyBytes,
    requestTimeout: limits.requestMs,
    logger: false,
  });
  const callTool = createFixture();
  const checked = credentials ? credentialFixture(credentials) : undefined;
  server.removeContentTypeParser('application/json');
  server.addContentTypeParser('application/json', { parseAs: 'buffer' }, parseJson);
  server.setErrorHandler(invalidRequest);
  server.setNotFoundHandler(methodRefused);
  server.post<{ Body: RequestBody }>('/', dispatch);
  return server;

  /** Echo a validated id without exposing credentials, request values or parsing errors. */
  function dispatch(request: FastifyRequest<{ Body: RequestBody }>, reply: FastifyReply)
  {
    const call = request.body;
    const id = call?.id ?? null;
    try
    {
      if (!call || !('method' in call))
        throw new Error(DemoFailure.Request);
      checkHeaders(request.headers, call, checked !== undefined);
      const result = execute(call, request.headers);
      return reply.send({ jsonrpc: jsonRpc, id, result });
    }
    catch (cause)
    {
      const stale = cause instanceof Error && cause.message === DemoFailure.Revision;
      const message = stale ? DemoFailure.Revision : DemoFailure.Request;
      return reply.send({ jsonrpc: jsonRpc, id, error: { code: invalidParameters, message } });
    }
  }

  /** Keep discovery public and prevent a list request from carrying tool arguments. */
  function execute(call: z.infer<typeof requestSchema>, headers: RequestHeaders)
  {
    const { name, arguments: args } = call.params;
    if (call.method === methods.Call && name)
    {
      const revision = headers['x-opencrane-mcp-revision'];
      if (checked)
        return checked.call(name, args, revision, headers.authorization);
      return callTool(name, args, revision);
    }
    if (name !== undefined || args !== undefined)
      throw new Error(DemoFailure.Request);
    if (call.method === methods.Discover)
      return discovery;
    if (call.method === methods.List)
      return checked?.catalogue ?? catalogue;
    throw new Error(DemoFailure.Request);
  }
}

/** Refuse sessions, stray credentials and headers that contradict the JSON body. */
function checkHeaders(
  headers: RequestHeaders,
  call: z.infer<typeof requestSchema>,
  credentialled: boolean,
)
{
  if (headers['mcp-protocol-version'] !== protocolVersion || headers['mcp-method'] !== call.method
    || (headers['mcp-name'] ?? '') !== (call.params.name ?? ''))
    throw new Error(DemoFailure.Request);

  if (headers['mcp-session-id'] !== undefined || headers.cookie !== undefined
    || headers['proxy-authorization'] !== undefined)
    throw new Error(DemoFailure.Request);

  if (!credentialled && headers.authorization !== undefined)
    throw new Error(DemoFailure.Request);
}

/** Reject malformed UTF-8, duplicate fields and batches before decoding one JSON-RPC request. */
function parseJson(
  _request: FastifyRequest,
  body: string | Buffer,
  done: (error: Error | null, value?: RequestBody) => void,
)
{
  try
  {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(body));
    const json = losslessJson(text);
    if (Array.isArray(json.value))
      throw new Error(DemoFailure.Request);
    const parsed = envelope.safeParse(JSON.parse(text));
    done(null, parsed.success ? parsed.data : null);
  }
  catch (cause)
  {
    done(new Error(DemoFailure.Request, { cause }));
  }
}

/** Use a fixed refusal when the HTTP body cannot provide a trusted request id. */
function invalidRequest(_error: Error, _request: FastifyRequest, reply: FastifyReply)
{
  reply.code(400);
  const error = { code: invalidMessage, message: DemoFailure.Request };
  return reply.send({ jsonrpc: jsonRpc, id: null, error });
}

/** Refuse session methods and all other paths without starting a session. */
function methodRefused(_request: FastifyRequest, reply: FastifyReply)
{
  reply.code(405);
  return reply.send({ error: DemoFailure.Method });
}
