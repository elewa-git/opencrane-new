import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import { createHash, randomUUID } from 'node:crypto';
import { exportSPKI, generateKeyPair, SignJWT } from 'jose';
import { z } from 'zod';

const consentSchema = z.object({ response_type: z.literal('code'), client_id: z.string(),
  redirect_uri: z.url(), scope: z.string(), state: z.string(), nonce: z.string(),
  code_challenge: z.string(), code_challenge_method: z.literal('S256') });
type Consent = z.infer<typeof consentSchema>;

/** Offer browser consent and one-use codes without a real account or an external service. */
export async function localOAuthProvider(redirectUri: string) {
  const app = Fastify();
  const keys = await generateKeyPair('RS256');
  const publicKey = await exportSPKI(keys.publicKey);
  const issuer = 'https://mcp.example.test/';
  const clientId = 'local-oauth';
  const approvals = new Map<string, Consent>();
  const codes = new Map<string, Consent>();
  const access = new Set<string>();
  let exchanges = 0;
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, parseForm);
  function parseForm(_request: unknown, body: string | Buffer,
    done: (error: Error | null, result?: unknown) => void) {
    done(null, new URLSearchParams(body.toString()));
  }
  app.get('/authorize', consent);
  app.post('/decision', decision);
  app.post('/token', exchange);
  async function consent(request: FastifyRequest, reply: FastifyReply) {
    const input = consentSchema.parse(request.query);
    if (input.client_id !== clientId || input.redirect_uri !== redirectUri) {
      return reply.code(400).send({ error: 'invalid_request' });
    }
    const approvalId = randomUUID();
    approvals.set(approvalId, input);
    // Display only fixed fixture text; keep provider parameters out of the HTML.
    return reply.type('text/html').send(`<h1>Local tool account</h1>
      <p>Allow OpenCrane to read your local test records?</p>
      <form method="post" action="/decision"><input type="hidden" name="approvalId"
      value="${approvalId}"><button name="decision" value="allow">Allow access</button>
      <button name="decision" value="cancel">Cancel</button></form>`);
  }
  async function decision(request: FastifyRequest,
    reply: FastifyReply) {
    const body = z.instanceof(URLSearchParams).parse(request.body);
    const approvalId = body.get('approvalId') ?? '';
    const input = approvals.get(approvalId);
    approvals.delete(approvalId);
    if (!input) return reply.code(400).send({ error: 'invalid_request' });
    const callback = new URL(redirectUri);
    callback.searchParams.set('state', input.state);
    callback.searchParams.set('iss', issuer);
    if (body.get('decision') === 'allow') {
      const code = randomUUID();
      codes.set(code, input);
      callback.searchParams.set('code', code);
    } else {
      callback.searchParams.set('error', 'access_denied');
    }
    return reply.redirect(callback.href);
  }
  async function exchange(request: FastifyRequest,
    reply: FastifyReply) {
    const body = z.instanceof(URLSearchParams).parse(request.body);
    const code = body.get('code') ?? '';
    const input = codes.get(code);
    codes.delete(code);
    const hash = createHash('sha256');
    hash.update(body.get('code_verifier') ?? '');
    if (!input || body.get('grant_type') !== 'authorization_code' ||
        body.get('client_id') !== clientId || body.get('redirect_uri') !== redirectUri ||
        hash.digest('base64url') !== input.code_challenge) {
      return reply.code(400).send({ error: 'invalid_grant' });
    }
    exchanges += 1;
    const token = randomUUID();
    access.add(token);
    const identity = new SignJWT({ nonce: input.nonce });
    identity.setProtectedHeader({ alg: 'RS256' });
    identity.setIssuer(issuer).setAudience(clientId).setSubject('local-account');
    identity.setIssuedAt().setExpirationTime('1h');
    const idToken = await identity.sign(keys.privateKey);
    return { access_token: token, token_type: 'Bearer', expires_in: 3600,
      scope: input.scope, id_token: idToken };
  }
  await app.ready();
  return { app, issuer, clientId, publicKey, access, exchanges: () => exchanges };
}
