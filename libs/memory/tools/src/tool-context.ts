/** @file Check that the gateway signed this Memory operation for the current turn and request. */

import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { z } from 'zod';

import { recordIdSchema as identifier } from '@opencrane/events-fields/ids';
import { MemoryTool } from '@opencrane/events/memory-server-id';
import type { toolCallMethod } from '@opencrane/protocol-tools-requests/call';
import { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { memoryContextLifetimeMs, type personalMemoryTools } from '@opencrane/events/memory-recall';

import { MemoryToolRefusal } from './tool-reply.types.ts';

const millisecondsPerSecond = 1_000;
const maximumScopes = 1;
const maximumCallIdLength = 200;
const privateAccess = 'private';
const digestPattern = /^[a-f0-9]{64}$/u;
const text = z.string();
const digest = text.regex(digestPattern);
const integer = z.int();
const generation = integer.positive();
const revision = integer.nonnegative();
const scopeList = z.array(digest);
const nonEmptyCallId = text.min(1);
const preparingFlag = z.boolean();
const preparationId = z.uuid();
const operations = [
  MemoryTool.Recall, MemoryTool.Remember, MemoryTool.Correct, MemoryTool.Forget,
  InventoryMethod.Discover, InventoryMethod.List,
] as const;

const dispatchSchema = z.object({
  permitDigest: digest,
  backendGeneration: identifier,
  schemaDigest: digest,
  policyRevision: revision,
});

/** Identify the exact policy and backend chosen for this authorised call. */
export type MemoryDispatch = z.infer<typeof dispatchSchema>;

/**
 * Validate decoded Memory fields without granting access or authenticating a caller.
 * Use verifyMemoryContext to check a signed request before checking current permissions.
 */
export const memoryContextClaims = z.object({
  silo: identifier,
  requester: identifier,
  assistant: identifier,
  computer: identifier,
  generation,
  conversation: identifier,
  turn: identifier,
  thread: identifier,
  operation: z.enum(operations),
  scopes: scopeList.max(maximumScopes),
  contentAccess: z.literal(privateAccess),
  bodyDigest: digest,
  callId: nonEmptyCallId.max(maximumCallIdLength),
  requestId: z.uuid(),
  preparing: preparingFlag.optional(),
  preparationId: preparationId.optional(),
  inputGeneration: identifier.optional(),
  dispatch: dispatchSchema,
  contextPosition: revision,
  exp: z.number(),
  iat: z.number(),
});

/** Describe the fields bound to a single Memory tool request. */
export type MemoryContext = z.infer<typeof memoryContextClaims>;

type MemoryToolName = typeof personalMemoryTools[number]['name'];
type DiscoveryMethod = Exclude<MemoryContext['operation'], MemoryToolName>;

/** Compare the signed claims with the parsed request without exposing its text or headers. */
type MemoryRequestBinding = {
  bodyDigest: string;
  input: { operation: MemoryToolName; scopeId: string } | undefined;
  request: {
    method: DiscoveryMethod | typeof toolCallMethod;
    params: { _meta: { threadId: string; callId: string } };
  };
};

/** A signed request must name the issuer whose public keys the service trusts. */
type MemoryIssuer = { jwks: JSONWebKeySet; issuer: string };

const refusalCode = z.enum(Object.values(MemoryToolRefusal));

/** Report a refusal without revealing the private data that triggered it. */
export class MemoryToolRefused extends Error
{
  /** Limit the reason to one the caller may receive. */
  constructor(code: z.infer<typeof refusalCode>)
  {
    super(refusalCode.parse(code));
  }
}

/** Check the signature and match this request before checking the caller's current rights. */
export async function verifyMemoryContext(token: string, identity: MemoryIssuer,
  parsed: MemoryRequestBinding)
{
  const keys = createLocalJWKSet(identity.jwks);
  const requirements = {
    issuer: identity.issuer,
    audience: 'memory-mcp',
    algorithms: ['ES256'],
    requiredClaims: ['exp', 'iat'],
  };
  const verified = await jwtVerify(token, keys, requirements);
  const claims = memoryContextClaims.parse(verified.payload);
  const operation = parsed.input ? parsed.input.operation : parsed.request.method;
  const scopes = parsed.input ? [parsed.input.scopeId] : [];
  const matchingScopes = claims.scopes.length === scopes.length && claims.scopes[0] === scopes[0];
  const maximumLifetimeMs = memoryContextLifetimeMs(operation, claims.preparing);
  const maximumExpiry = claims.iat + maximumLifetimeMs / millisecondsPerSecond;
  if (claims.exp * millisecondsPerSecond <= Date.now() ||
      claims.exp <= claims.iat || claims.exp > maximumExpiry ||
      claims.iat * millisecondsPerSecond > Date.now() || claims.bodyDigest !== parsed.bodyDigest ||
      claims.operation !== operation || !matchingScopes ||
      claims.thread !== parsed.request.params._meta.threadId ||
      claims.callId !== parsed.request.params._meta.callId) {
    throw new Error('Memory context refused');
  }
  return claims;
}

/** Bind the request to one live turn in the signed computer session. */
export type ThreadIdentity = Pick<MemoryContext, 'silo' | 'requester' | 'assistant' | 'computer' |
  'generation' | 'conversation' | 'turn' | 'thread'>;
