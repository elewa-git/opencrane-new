import { sha256Hex } from '@opencrane/events/digest';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { remoteEndpoint } from '../address-policy.ts';
import { decodeToken, readResponse } from '../connection-custody-response.ts';

const issuer = 'https://auth.openai.com';
const authorization = issuer + '/api/accounts/authorize';
const tokenEndpoint = issuer + '/api/accounts/oauth/token';
const jwksUri = issuer + '/.well-known/jwks.json';
const resource = 'https://api.openai.com/v1';
const required = ['openid', 'offline_access', 'resource.invoke', 'chatgpt.tokens.use.direct'];
const metadata = z.object({ issuer: z.literal(issuer), authorization_endpoint: z.literal(authorization),
  token_endpoint: z.literal(tokenEndpoint), jwks_uri: z.literal(jwksUri) });
const registration = {
  approvedForHostedPlan: z.literal(true),
  clientId: z.string().regex(/^[\w.-]{1,256}$/u).refine(id => id !== 'dynamic_agent_client'),
  redirectUri: z.string().max(512),
  directory: z.string().refine(isAbsolute),
  encryptionKey: z.string().length(44),
};
const client = z.discriminatedUnion('tokenEndpointAuthMethod', [
  z.strictObject({ ...registration, tokenEndpointAuthMethod: z.literal('none') }),
  z.strictObject({ ...registration, tokenEndpointAuthMethod: z.literal('client_secret_basic'),
    clientSecret: z.string().min(1).max(4096) }),
]);
export type Client = z.infer<typeof client>;

/** Require a hosted registration, the exact callback and a 256-bit key before sign-in. */
export async function loadClient(filename: string) {
  try {
    const config = client.parse(JSON.parse(await readFile(filename, 'utf8')));
    const origin = remoteEndpoint(config.redirectUri).origin;
    const key = decodeToken(config.encryptionKey);
    if (key?.length === 32 && config.redirectUri === origin + '/api/me/chatgpt/callback') {
      return { config, origin, key };
    }
  } catch {
    // The configuration and validation details may include private client credentials.
  }
  throw new Error('ChatGPT sign-in configuration unavailable');
}

/** Limit response size and time. Refuse redirects to keep requests on trusted endpoints. */
async function request(url: string, options: RequestInit = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('ChatGPT sign-in unavailable');
  }
  return readResponse(response, 65536);
}

/** Generate independent URL-safe secrets for state, the ID token nonce and PKCE. */
function randomValue() {
  return randomBytes(32).toString('base64url');
}

/** Stop sign-in if OpenAI advertises endpoints that differ from the ones we trust. */
export async function verifyDiscovery() {
  metadata.parse(await request(issuer + '/.well-known/openid-configuration'));
}

/** Send the PKCE challenge to the browser and keep the verifier for code exchange. */
export function authorize(config: Client) {
  const state = randomValue();
  const nonce = randomValue();
  const verifier = randomValue();
  const query = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code',
    scope: [...required, 'profile', 'email'].join(' '), resource, state, nonce,
    code_challenge: Buffer.from(sha256Hex(verifier), 'hex').toString('base64url'),
    code_challenge_method: 'S256',
  });
  return { state, nonce, verifier, url: authorization + '?' + query.toString() };
}

const jwks = z.object({ keys: z.array(z.object({ kty: z.string() }).passthrough()) });
/** Bind the signed ID token to this client and attempt, exposing only verified email. */
async function identify(idToken: string, audience: string, nonce: string) {
  const keys = createLocalJWKSet(jwks.parse(await request(jwksUri)));
  const { payload, protectedHeader } = await jwtVerify(idToken, keys, {
    algorithms: ['RS256'], issuer, audience, maxTokenAge: '10 minutes',
    requiredClaims: ['sub', 'nonce', 'exp', 'iat'],
  });
  const multiple = Array.isArray(payload.aud) && payload.aud.length > 1;
  if (!protectedHeader.kid || payload['nonce'] !== nonce ||
    ((multiple || payload['azp'] !== undefined) && payload['azp'] !== audience)) {
    throw new Error('ChatGPT identity invalid');
  }
  const subject = z.string().min(1).max(512).parse(payload.sub);
  const email = z.email().max(320).safeParse(payload['email']);
  return payload['email_verified'] === true && email.success ? { subject, email: email.data } : { subject };
}

/** Form-encode each client credential before joining the pair for OAuth Basic auth. */
function formValue(value: string) {
  return new URLSearchParams({ v: value }).toString().slice(2);
}
const grant = z.object({
  access_token: z.string().min(1), refresh_token: z.string().min(1),
  expires_in: z.int().positive().max(31536000), token_type: z.string().regex(/^Bearer$/iu),
  id_token: z.string().min(1), scope: z.string(),
});
export const credential = z.strictObject({
  scopes: z.array(z.string()).refine(values => required.every(scope => values.includes(scope))),
  subject: z.string().min(1), email: z.email().max(320).optional(),
  accessToken: z.string().min(1), refreshToken: z.string().min(1), expiresAt: z.int(),
});
export type Credential = z.infer<typeof credential>;

/** Return undefined for missing consent so the UI can distinguish it from invalid tokens. */
export async function exchange(config: Client, code: string, attempt: { nonce: string; verifier: string }) {
  const headers = new Headers({ 'content-type': 'application/x-www-form-urlencoded' });
  if (config.tokenEndpointAuthMethod === 'client_secret_basic') {
    const basic = formValue(config.clientId) + ':' + formValue(config.clientSecret);
    headers.set('authorization', 'Basic ' + Buffer.from(basic).toString('base64'));
  }
  const body = new URLSearchParams({
    client_id: config.clientId, grant_type: 'authorization_code', redirect_uri: config.redirectUri,
    code, code_verifier: attempt.verifier, resource,
  });
  const now = Date.now();
  const response = await request(tokenEndpoint, { method: 'POST', headers, body });
  const scopes = new Set(z.object({ scope: z.string().optional() }).parse(response).scope?.split(' '));
  if (!required.every(scope => scopes.has(scope))) return undefined;
  const tokens = grant.parse(response);
  const identity = await identify(tokens.id_token, config.clientId, attempt.nonce);
  return { ...identity, scopes: [...scopes], accessToken: tokens.access_token, refreshToken: tokens.refresh_token,
    expiresAt: now + tokens.expires_in * 1000 };
}
