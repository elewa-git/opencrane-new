import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import { createHash, randomUUID } from 'node:crypto';
import { exportSPKI, generateKeyPair, SignJWT } from 'jose';
import { z } from 'zod';

export const localOAuthSubject = 'local-account';

const consentSchema = z.object({ response_type: z.literal('code'), client_id: z.string(),
  redirect_uri: z.url(), scope: z.string(), state: z.string(), nonce: z.string(),
  code_challenge: z.string(), code_challenge_method: z.literal('S256') });
type Consent = z.infer<typeof consentSchema>;
interface ProviderState {
  redirectUri: string;
  clientId: string;
  issuer: string;
  keys: Awaited<ReturnType<typeof generateKeyPair>>;
  approvals: Map<string, Consent>;
  codes: Map<string, Consent>;
  accessToken: string;
  exchanges: number;
}

/** Offer browser consent and one-use codes without a real account or an external service. */
export async function localOAuthProvider(redirectUri: string, accessToken: string = randomUUID()) {
  const app = Fastify();
  const keys = await generateKeyPair('RS256');
  const publicKey = await exportSPKI(keys.publicKey);
  const issuer = 'https://mcp.example.test/';
  const clientId = 'local-oauth';
  const state: ProviderState = { redirectUri, keys, issuer, clientId, accessToken,
    approvals: new Map(), codes: new Map(), exchanges: 0 };
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, parseForm);
  app.get('/authorize', consent);
  app.post('/decision', decision);
  app.post('/token', exchange);
  function consent(request: FastifyRequest, reply: FastifyReply) {
    return consentPage(state, request, reply);
  }
  function decision(request: FastifyRequest, reply: FastifyReply) {
    return consentDecision(state, request, reply);
  }
  function exchange(request: FastifyRequest, reply: FastifyReply) {
    return exchangeCode(state, request, reply);
  }
  function exchanges() { return state.exchanges; }
  await app.ready();
  return { app, issuer, clientId, publicKey, exchanges };
}

function parseForm(_request: unknown, body: string | Buffer,
  done: (error: Error | null, result?: unknown) => void) {
  done(null, new URLSearchParams(body.toString()));
}
function consentPage(state: ProviderState, request: FastifyRequest, reply: FastifyReply) {
  const input = consentSchema.parse(request.query);
  if (input.client_id !== state.clientId || input.redirect_uri !== state.redirectUri) {
    return reply.code(400).send({ error: 'invalid_request' });
  }
  const approvalId = randomUUID();
  state.approvals.set(approvalId, input);
  // Display only fixed fixture text; keep provider parameters out of the HTML.
  return reply.type('text/html').send(`<meta name="viewport" content="width=device-width">
    <style>body { font: 18px sans-serif; padding: 1rem; }
    button { min-height: 44px; padding: .75rem; margin: .25rem; font: inherit; }</style>
    <h1>Local tool account</h1>
    <p>Allow OpenCrane to read your local test records?</p>
    <form method="post" action="/decision"><input type="hidden" name="approvalId"
    value="${approvalId}"><button name="decision" value="allow">Allow access</button>
    <button name="decision" value="cancel">Cancel</button></form>`);
}
function consentDecision(state: ProviderState, request: FastifyRequest, reply: FastifyReply) {
  const body = z.instanceof(URLSearchParams).parse(request.body);
  const approvalId = body.get('approvalId') ?? '';
  const input = state.approvals.get(approvalId);
  state.approvals.delete(approvalId);
  if (!input) return reply.code(400).send({ error: 'invalid_request' });
  const callback = new URL(state.redirectUri);
  callback.searchParams.set('state', input.state);
  callback.searchParams.set('iss', state.issuer);
  if (body.get('decision') === 'allow') {
    const code = randomUUID();
    state.codes.set(code, input);
    callback.searchParams.set('code', code);
  } else {
    callback.searchParams.set('error', 'access_denied');
  }
  return reply.redirect(callback.href);
}
async function exchangeCode(state: ProviderState, request: FastifyRequest, reply: FastifyReply) {
  const body = z.instanceof(URLSearchParams).parse(request.body);
  const code = body.get('code') ?? '';
  const input = state.codes.get(code);
  state.codes.delete(code);
  const hash = createHash('sha256');
  hash.update(body.get('code_verifier') ?? '');
  if (!input || body.get('grant_type') !== 'authorization_code' ||
      body.get('client_id') !== state.clientId || body.get('redirect_uri') !== state.redirectUri ||
      hash.digest('base64url') !== input.code_challenge) {
    return reply.code(400).send({ error: 'invalid_grant' });
  }
  state.exchanges += 1;
  const identity = new SignJWT({ nonce: input.nonce });
  identity.setProtectedHeader({ alg: 'RS256' });
  identity.setIssuer(state.issuer);
  identity.setAudience(state.clientId);
  identity.setSubject(localOAuthSubject);
  identity.setIssuedAt();
  identity.setExpirationTime('1h');
  const idToken = await identity.sign(state.keys.privateKey);
  return { access_token: state.accessToken, token_type: 'Bearer', expires_in: 3600,
    scope: input.scope, id_token: idToken };
}
