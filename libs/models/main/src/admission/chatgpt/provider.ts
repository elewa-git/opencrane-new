/** @file Check provider sign-in and renew an existing personal ChatGPT grant. */

import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { createLocalJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';

import { sha256Hex } from '@opencrane/events-digest';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { remoteEndpoint } from '@opencrane/isolation/network/address-policy';
import { decodeToken, readResponse } from '@opencrane/secrets/connection-custody-response';
import { required, type Credential } from '@opencrane/secrets/chatgpt-schema';

import { client, ClientAuthentication } from './registration.ts';
import { GrantStatus, type Client, type IdentityAttempt, type Renewal } from './provider.types.ts';

/** Limit discovery documents, identity keys and OAuth token replies before validation. */
const maximumProviderReplyBytes = 65_536;

const providerTimeoutMs = 5_000;
const encryptionKeyBytes = 32;
const randomValueBytes = 32;
const maximumSubjectLength = 512;
const maximumEmailLength = 320;
const maximumGrantSeconds = 31_536_000;
const millisecondsPerSecond = 1_000;
const signInResponse = 'code';
const signInGrant = 'authorization_code';
const refreshGrant = 'refresh_token';
const invalidGrant = 'invalid_grant';
const identityAlgorithm = 'RS256';
const maximumTokenAge = '10 minutes';
const callbackPath = '/api/me/chatgpt/callback';
const issuer = 'https://auth.openai.com';
const authorization = issuer + '/api/accounts/authorize';
const tokenEndpoint = issuer + '/api/accounts/oauth/token';
const jwksUri = issuer + '/.well-known/jwks.json';
const resource = 'https://api.openai.com/v1';
/** Send requests for a linked account to the approved Responses endpoint. */
export const responsesEndpoint = resource + '/responses';
/** Direct a member with a confirmed plan limit to the provider's own usage page. */
export const manageUsageUrl = 'https://chatgpt.com/settings/usage';

const metadata = z.object({
  issuer: z.literal(issuer), authorization_endpoint: z.literal(authorization),
  token_endpoint: z.literal(tokenEndpoint), jwks_uri: z.literal(jwksUri) });

/** Require a hosted registration, the exact callback and a 256-bit key before sign-in. */
export async function loadClient(filename: string)
{
  try {
    const contents = await readFile(filename, 'utf8');
    const config = client.parse(JSON.parse(contents));
    const origin = remoteEndpoint(config.redirectUri).origin;
    const key = decodeToken(config.encryptionKey);
    if (key?.length === encryptionKeyBytes && config.redirectUri === origin + callbackPath) {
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
  const signal = AbortSignal.timeout(providerTimeoutMs);
  const settings: RequestInit = { ...options, redirect: 'error', signal };
  const response = await fetch(url, settings);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('ChatGPT sign-in unavailable');
  }
  return readResponse(response, validate, maximumProviderReplyBytes);
}

/** Generate independent URL-safe secrets for state, the ID token nonce and PKCE. */
function randomValue()
{
  const bytes = randomBytes(randomValueBytes);
  return bytes.toString('base64url');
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
  const digest = Buffer.from(sha256Hex(verifier), 'hex');
  const scopes = [...required, 'profile', 'email'];
  const query = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: signInResponse,
    scope: scopes.join(' '), resource, state, nonce,
    code_challenge: digest.toString('base64url'),
    code_challenge_method: 'S256',
  });
  return { state, nonce, verifier, url: authorization + '?' + query.toString() };
}

const keyIdentity = z.object({ kty: z.string() });
const identityKey = keyIdentity.catchall(messageJsonSchema);
const jwks = z.object({ keys: z.array(identityKey) });
const checkKeySet = jwks.parse.bind(jwks);
const text = z.string();
const requiredText = text.min(1);
const identitySubject = requiredText.max(maximumSubjectLength);
const emailAddress = z.email();
const identityEmail = emailAddress.max(maximumEmailLength);

/** Bind the signed ID token to this client and attempt, exposing only verified email. */
async function identify(idToken: string, audience: string, nonce: string)
{
  const keySet = await request(jwksUri, checkKeySet);
  const keys = createLocalJWKSet(keySet);
  const verifyOptions = {
    algorithms: [identityAlgorithm], issuer, audience, maxTokenAge: maximumTokenAge,
    requiredClaims: ['sub', 'nonce', 'exp', 'iat'],
  };
  const { payload, protectedHeader } = await jwtVerify(idToken, keys, verifyOptions);
  const multiple = Array.isArray(payload.aud) && payload.aud.length > 1;
  if (!protectedHeader.kid || payload['nonce'] !== nonce ||
    ((multiple || payload['azp'] !== undefined) && payload['azp'] !== audience)) {
    throw new Error('ChatGPT identity invalid');
  }
  const subject = identitySubject.parse(payload.sub);
  const email = identityEmail.safeParse(payload['email']);
  if (payload['email_verified'] === true && email.success)
    return { subject, email: email.data };
  return { subject };
}

/** Form-encode each client credential before joining the pair for OAuth Basic auth. */
function formValue(value: string)
{
  const fields = new URLSearchParams({ v: value });
  const encoded = fields.toString();
  const prefix = 'v=';
  return encoded.slice(prefix.length);
}

const seconds = z.int();
const positiveSeconds = seconds.positive();
const expiresIn = positiveSeconds.max(maximumGrantSeconds);
const bearer = text.regex(/^Bearer$/iu);
const grant = z.object({
  access_token: requiredText, refresh_token: requiredText,
  expires_in: expiresIn, token_type: bearer,
  id_token: requiredText, scope: text,
});
/** Build the token request headers, adding Basic auth only for confidential clients. */
function tokenHeaders(config: Client)
{
  const headers = new Headers({ 'content-type': 'application/x-www-form-urlencoded' });
  if (config.tokenEndpointAuthMethod === ClientAuthentication.Confidential) {
    const basic = formValue(config.clientId) + ':' + formValue(config.clientSecret);
    const pair = Buffer.from(basic);
    headers.set('authorization', 'Basic ' + pair.toString('base64'));
  }
  return headers;
}

/** Check consent before requiring tokens so a missing scope still means refusal. */
function consentedGrant(document: z.core.util.JSONType)
{
  const consent = z.object({ scope: text.optional() });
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
export async function exchange(config: Client, code: string, attempt: IdentityAttempt)
{
  const headers = tokenHeaders(config);
  const body = new URLSearchParams({
    client_id: config.clientId, grant_type: signInGrant, redirect_uri: config.redirectUri,
    code, code_verifier: attempt.verifier, resource,
  });
  const now = Date.now();
  const options = { method: 'POST', headers, body };
  const response = await request(tokenEndpoint, consentedGrant, options);
  if (!response)
    return undefined;
  const { scopes, tokens } = response;
  const identity = await identify(tokens.id_token, config.clientId, attempt.nonce);
  const consentBytes = randomBytes(randomValueBytes);
  const consentId = consentBytes.toString('hex');
  return { ...identity, consentId, scopes: [...scopes], accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: now + tokens.expires_in * millisecondsPerSecond };
}

const renewalReply = z.object({
  access_token: requiredText, refresh_token: requiredText.optional(),
  expires_in: expiresIn, token_type: bearer,
  id_token: requiredText.optional(), scope: text.optional(),
});
const revokedReply = z.object({ error: z.literal(invalidGrant) });
const revocationStatuses = new Set([400, 401]);

/** Read a refused token reply. Only `invalid_grant` means the member must sign in again. */
async function refusedOutcome(response: Response): Promise<Renewal>
{
  if (!revocationStatuses.has(response.status)) {
    await response.body?.cancel();
    return { outcome: GrantStatus.Unavailable };
  }
  try {
    const checkRevocation = revokedReply.safeParse.bind(revokedReply);
    const parsed = await readResponse(response, checkRevocation, maximumProviderReplyBytes);
    if (parsed.success)
      return { outcome: GrantStatus.Revoked };
  } catch {
    // An unreadable refusal is treated as temporary, so the grant is kept for a retry.
  }
  return { outcome: GrantStatus.Unavailable };
}

/** Send the refresh token to OpenAI. A network error or timeout is a temporary failure. */
async function requestRenewal(config: Client, refreshToken: string)
{
  const body = new URLSearchParams({
    client_id: config.clientId, grant_type: refreshGrant, refresh_token: refreshToken, resource,
  });
  const options: RequestInit = { method: 'POST', headers: tokenHeaders(config), body,
    redirect: 'error', signal: AbortSignal.timeout(providerTimeoutMs) };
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
  const verifyOptions = {
    algorithms: [identityAlgorithm], issuer, audience, maxTokenAge: maximumTokenAge,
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
    return { outcome: GrantStatus.Unavailable };
  const tokens = parsed.data;
  const scopes = renewedScopes(current, tokens.scope);
  if (!scopes)
    return { outcome: GrantStatus.Revoked };
  if (tokens.id_token) {
    const matches = await sameAccount(tokens.id_token, config.clientId, current.subject);
    if (!matches)
      return { outcome: GrantStatus.Revoked };
  }
  const next: Credential = { ...current, scopes, accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? current.refreshToken,
    expiresAt: requestedAt + tokens.expires_in * millisecondsPerSecond };
  return { outcome: GrantStatus.Renewed, credential: next };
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
    return { outcome: GrantStatus.Unavailable };
  if (!response.ok)
    return refusedOutcome(response);
  try {
    return await renewedCredential(config, current, response, requestedAt);
  } catch {
    // Reading the reply or checking its identity failed; keep the old grant and retry later.
    return { outcome: GrantStatus.Unavailable };
  }
}
