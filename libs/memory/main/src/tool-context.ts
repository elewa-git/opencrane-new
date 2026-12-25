import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { z } from 'zod';
import { recordIdSchema as identifier } from '@opencrane/events-fields/ids';
import type { toolCallMethod } from '@opencrane/protocol-tools-requests/call';
import { memoryContextLifetimeMs, type personalMemoryTools } from '@opencrane/events/memory-recall';

const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const dispatchSchema = z.object({ permitDigest: digest, backendGeneration: identifier,
  schemaDigest: digest, policyRevision: z.int().nonnegative() });
export type MemoryDispatch = z.infer<typeof dispatchSchema>;
const claimsSchema = z.object({ silo: identifier, requester: identifier, assistant: identifier,
  computer: identifier, generation: z.int().positive(), conversation: identifier,
  turn: identifier, thread: identifier,
  operation: z.enum(['recall', 'remember', 'correct', 'forget', 'server/discover', 'tools/list']),
  scopes: z.array(digest).max(1), contentAccess: z.literal('private'),
  bodyDigest: digest, callId: z.string().min(1).max(200), requestId: z.uuid(),
  preparing: z.boolean().optional(), preparationId: z.uuid().optional(),
  inputGeneration: identifier.optional(),
  dispatch: dispatchSchema, contextPosition: z.int().nonnegative(), exp: z.number(), iat: z.number() });
export type MemoryContext = z.infer<typeof claimsSchema>;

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

const refusalCode = z.enum(['agent_person_scope_only', 'memory_tool_configuration',
  'memory_tool_unavailable']);
export class MemoryToolRefused extends Error {
  /** Limit the reason to one the caller may receive. */
  constructor(code: z.infer<typeof refusalCode>) {
    super(refusalCode.parse(code));
  }
}

/** Check the signature and match this request before checking the caller's current rights. */
export async function verifyMemoryContext(token: string,
  identity: MemoryIssuer,
  parsed: MemoryRequestBinding) {
  const keys = createLocalJWKSet(identity.jwks);
  const verified = await jwtVerify(token, keys, { issuer: identity.issuer,
    audience: 'memory-mcp', algorithms: ['ES256'], requiredClaims: ['exp', 'iat'] });
  const claims = claimsSchema.parse(verified.payload);
  const operation = parsed.input ? parsed.input.operation : parsed.request.method;
  const scopes = parsed.input ? [parsed.input.scopeId] : [];
  const matchingScopes = claims.scopes.length === scopes.length && claims.scopes[0] === scopes[0];
  const maximumLifetimeMs = memoryContextLifetimeMs(operation, claims.preparing);
  const maximumExpiry = claims.iat + maximumLifetimeMs / 1000;
  if (claims.exp * 1000 <= Date.now() || claims.exp <= claims.iat || claims.exp > maximumExpiry ||
      claims.iat * 1000 > Date.now() || claims.bodyDigest !== parsed.bodyDigest ||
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
