/** @file Check provider sign-in and renew an existing personal ChatGPT grant. */

import { sha256Hex } from '@opencrane/events-digest';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { remoteEndpoint } from '@opencrane/isolation/network/address-policy';
import { decodeToken, readResponse } from '@opencrane/secrets/connection-custody-response';
import { required, type Credential } from '@opencrane/secrets/chatgpt-schema';

/** Limit discovery documents, identity keys and OAuth token replies before validation. */
const maximumProviderReplyBytes = 65_536;

const issuer = 'https://auth.openai.com';
const authorization = issuer + '/api/accounts/authorize';
const tokenEndpoint = issuer + '/api/accounts/oauth/token';
const jwksUri = issuer + '/.well-known/jwks.json';
const resource = 'https://api.openai.com/v1';
/** Send requests for a linked account to the approved Responses endpoint. */
export const responsesEndpoint = resource + '/responses';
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
export async function loadClient(filename: string)
{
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
async function request<Reply>(
  url: string,
  validate: (document: z.core.util.JSONType) => Reply,
  options: RequestInit = {},
): Promise<Reply>
{
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('ChatGPT sign-in unavailable');
  }
  return readResponse(response, validate, maximumProviderReplyBytes);
}

/** Generate independent URL-safe secrets for state, the ID token nonce and PKCE. */
function randomValue()
{
  return randomBytes(32).toString('base64url');
}

/** Stop sign-in if OpenAI advertises endpoints that differ from the ones we trust. */
export async function verifyDiscovery()
{
  const checkDiscovery = metadata.parse.bind(metadata);
  await request(issuer + '/.well-known/openid-configuration', checkDiscovery);
}

/** Send the PKCE challenge to the browser and keep the verifier for code exchange. */
export function authorize(config: Client)
{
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
const checkKeySet = jwks.parse.bind(jwks);

/** Bind the signed ID token to this client and attempt, exposing only verified email. */
async function identify(idToken: string, audience: string, nonce: string)
{
  const keySet = await request(jwksUri, checkKeySet);
  const keys = createLocalJWKSet(keySet);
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
function formValue(value: string)
{
  return new URLSearchParams({ v: value }).toString().slice(2);
}
const grant = z.object({
  access_token: z.string().min(1), refresh_token: z.string().min(1),
  expires_in: z.int().positive().max(31536000), token_type: z.string().regex(/^Bearer$/iu),
  id_token: z.string().min(1), scope: z.string(),
});
/** Build the token request headers, adding Basic auth only for confidential clients. */
function tokenHeaders(config: Client)
{
  const headers = new Headers({ 'content-type': 'application/x-www-form-urlencoded' });
  if (config.tokenEndpointAuthMethod === 'client_secret_basic') {
    const basic = formValue(config.clientId) + ':' + formValue(config.clientSecret);
    headers.set('authorization', 'Basic ' + Buffer.from(basic).toString('base64'));
  }
  return headers;
}

/** Check consent before requiring tokens so a missing scope still means refusal. */
function consentedGrant(document: z.core.util.JSONType)
{
  const scope = z.string();
  const consent = z.object({ scope: scope.optional() });
  const reply = consent.parse(document);
  const scopes = new Set(reply.scope?.split(' '));

  /** Require every permission needed for personal plan requests. */
  function isGranted(name: string)
  {
    return scopes.has(name);
  }

  if (!required.every(isGranted))
    return undefined;
  const tokens = grant.parse(document);
  return { scopes, tokens };
}

/**
 * Return undefined for missing consent. Give each verified consent a private id even
 * when the issuer reuses both tokens.
 */
export async function exchange(config: Client, code: string, attempt: { nonce: string; verifier: string })
{
  const headers = tokenHeaders(config);
  const body = new URLSearchParams({
    client_id: config.clientId, grant_type: 'authorization_code', redirect_uri: config.redirectUri,
    code, code_verifier: attempt.verifier, resource,
  });
  const now = Date.now();
  const options = { method: 'POST', headers, body };
  const response = await request(tokenEndpoint, consentedGrant, options);
  if (!response)
    return undefined;
  const { scopes, tokens } = response;
  const identity = await identify(tokens.id_token, config.clientId, attempt.nonce);
  const consentId = randomBytes(32).toString('hex');
  return { ...identity, consentId, scopes: [...scopes], accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token, expiresAt: now + tokens.expires_in * 1000 };
}

const renewalReply = z.object({
  access_token: z.string().min(1), refresh_token: z.string().min(1).optional(),
  expires_in: z.int().positive().max(31536000), token_type: z.string().regex(/^Bearer$/iu),
  id_token: z.string().min(1).optional(), scope: z.string().optional(),
});
const revokedReply = z.object({ error: z.literal('invalid_grant') });
const revocationStatuses = new Set([400, 401]);

export type Renewal =
  | { outcome: 'renewed'; credential: Credential }
  | { outcome: 'revoked' }
  | { outcome: 'unavailable' };

/** Read a refused token reply. Only `invalid_grant` means the member must sign in again. */
async function refusedOutcome(response: Response): Promise<Renewal>
{
  if (!revocationStatuses.has(response.status)) {
    await response.body?.cancel();
    return { outcome: 'unavailable' };
  }
  try {
    const checkRevocation = revokedReply.safeParse.bind(revokedReply);
    const parsed = await readResponse(response, checkRevocation, maximumProviderReplyBytes);
    if (parsed.success)
      return { outcome: 'revoked' };
  } catch {
    // An unreadable refusal is treated as temporary, so the grant is kept for a retry.
  }
  return { outcome: 'unavailable' };
}

/** Send the refresh token to OpenAI. A network error or timeout is a temporary failure. */
async function requestRenewal(config: Client, refreshToken: string)
{
  const body = new URLSearchParams({
    client_id: config.clientId, grant_type: 'refresh_token', refresh_token: refreshToken, resource,
  });
  const options: RequestInit = { method: 'POST', headers: tokenHeaders(config), body,
    redirect: 'error', signal: AbortSignal.timeout(5000) };
  try {
    return await fetch(tokenEndpoint, options);
  } catch {
    return undefined;
  }
}

/** Check that a renewed ID token, when sent, still names the account that was linked. */
async function sameAccount(idToken: string, audience: string, subject: string)
{
  const keySet = await request(jwksUri, checkKeySet);
  const keys = createLocalJWKSet(keySet);
  const verifyOptions = { algorithms: ['RS256'], issuer, audience, maxTokenAge: '10 minutes',
    requiredClaims: ['sub', 'exp', 'iat'] };
  const { payload } = await jwtVerify(idToken, keys, verifyOptions);
  return payload.sub === subject;
}

/** Keep the stored scopes unless the reply lists new ones. Missing permissions mean revoked. */
function renewedScopes(current: Credential, scope: string | undefined)
{
  if (scope === undefined)
    return current.scopes;
  const scopes = scope.split(' ');
  /** Check one required permission is still in the renewed reply. */
  function isGranted(name: string)
  {
    return scopes.includes(name);
  }
  const complete = required.every(isGranted);
  return complete ? scopes : undefined;
}

/** Turn a successful token reply into the next stored grant, or explain why it cannot be one. */
async function renewedCredential(config: Client, current: Credential, response: Response,
  requestedAt: number): Promise<Renewal>
{
  const checkRenewal = renewalReply.safeParse.bind(renewalReply);
  const parsed = await readResponse(response, checkRenewal, maximumProviderReplyBytes);
  if (!parsed.success)
    return { outcome: 'unavailable' };
  const tokens = parsed.data;
  const scopes = renewedScopes(current, tokens.scope);
  if (!scopes)
    return { outcome: 'revoked' };
  if (tokens.id_token) {
    const matches = await sameAccount(tokens.id_token, config.clientId, current.subject);
    if (!matches)
      return { outcome: 'revoked' };
  }
  const next: Credential = { ...current, scopes, accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? current.refreshToken,
    expiresAt: requestedAt + tokens.expires_in * 1000 };
  return { outcome: 'renewed', credential: next };
}

/**
 * Exchange the stored refresh token for a new grant. Separates a revoked grant, which needs a
 * fresh sign-in, from a temporary failure, which leaves the stored grant untouched for a retry.
 * The result holds tokens and must stay inside the models process.
 */
export async function renewGrant(config: Client, current: Credential): Promise<Renewal>
{
  const requestedAt = Date.now();
  const response = await requestRenewal(config, current.refreshToken);
  if (!response)
    return { outcome: 'unavailable' };
  if (!response.ok)
    return refusedOutcome(response);
  try {
    return await renewedCredential(config, current, response, requestedAt);
  } catch {
    // Reading the reply or checking its identity failed; keep the old grant and retry later.
    return { outcome: 'unavailable' };
  }
}
