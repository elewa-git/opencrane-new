import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, vi } from 'vitest';
import type { ChatGptLink } from '../../src/admission/chatgpt/link.types.ts';

const issuer = 'https://auth.openai.com';
const discovery = { issuer, authorization_endpoint: issuer + '/api/accounts/authorize',
  token_endpoint: issuer + '/api/accounts/oauth/token',
  jwks_uri: issuer + '/.well-known/jwks.json' };
const origin = 'https://assistant.example.com';
const clientId = 'approved-test-client';
const redirectUri = origin + '/api/me/chatgpt/callback';
export const registration = { clientId, redirectUri, approvedForHostedPlan: true,
  tokenEndpointAuthMethod: 'client_secret_basic', clientSecret: 'demo secret',
  encryptionKey: Buffer.alloc(32, 7).toString('base64') };
export const scope = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
export const session = { sessionDigest: 'c'.repeat(64), origin };
const start = { ...session, action: 'start', returnTo: 'account' } as const;
const keys = await generateKeyPair('RS256');
const jwk = { ...await exportJWK(keys.publicKey), kid: 'renewal-key', alg: 'RS256' };

/** Rotate both tokens, which is what the offline issuer does by default. */
export function rotatedReply() {
  return Response.json({ access_token: 'access-rotated', refresh_token: 'refresh-rotated',
    token_type: 'Bearer', expires_in: 3600, scope });
}

/** Save a new nonce for each connection and keep each test's simulated issuer separate. */
export function testIssuer(issued: number,
  refresh: (token: string | null) => Response | Promise<Response> = rotatedReply) {
  let nonce: string;
  const state = { signInCount: 0, reuseSignInTokens: false };

  /** Sign an ID token as the offline issuer for the given account. */
  async function idToken(subject: string, extra: Record<string, unknown> = {}) {
    const payload = { iss: issuer, sub: subject, aud: clientId, iat: issued, exp: issued + 300,
      email: 'fixture@example.com', email_verified: true, ...extra };
    return new SignJWT(payload).setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
      .sign(keys.privateKey);
  }

  /** Sign each consent separately even when the issuer returns identical tokens. */
  async function signInReply() {
    state.signInCount++;
    const tokenNumber = state.reuseSignInTokens ? 1 : state.signInCount;
    const token = await idToken('account-1', { nonce });
    return Response.json({ id_token: token, scope, token_type: 'Bearer', expires_in: 120,
      access_token: `access-sign-in-${tokenNumber}`, refresh_token: `refresh-sign-in-${tokenNumber}` });
  }

  /** Stand in for OpenAI's sign-in endpoints so no real account or network is used. */
  async function offlineIssuer(input: string | URL | Request, init?: RequestInit) {
    const url = input instanceof Request ? input.url : String(input);
    expect(init?.redirect).toBe('error');
    if (url === issuer + '/.well-known/openid-configuration') return Response.json(discovery);
    if (url === discovery.jwks_uri) return Response.json({ keys: [jwk] });
    if (url !== discovery.token_endpoint) throw new Error('Unexpected provider request');
    if (!(init?.body instanceof URLSearchParams)) throw new Error('Invalid body');
    const form = init.body;
    if (form.get('grant_type') === 'authorization_code') return signInReply();
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('client_id')).toBe(clientId);
    expect(form.get('resource')).toBe('https://api.openai.com/v1');
    expect(form.has('client_secret')).toBe(false);
    const basic = Buffer.from(clientId + ':demo+secret').toString('base64');
    expect(new Headers(init.headers).get('authorization')).toBe('Basic ' + basic);
    return refresh(form.get('refresh_token'));
  }

  /** Link the member’s ChatGPT account through the normal sign-in callback. */
  async function signIn(link: ChatGptLink, member: string, fresh: () => Promise<void>) {
    const begun = await link('one', member, start, fresh);
    if (begun.status !== 'redirect') throw new Error('Missing sign-in redirect');
    const query = new URL(begun.url).searchParams;
    nonce = query.get('nonce')!;
    const callback = { ...session, action: 'callback' as const, state: query.get('state')!,
      code: 'one-use-code' };
    const result = await link('one', member, callback, fresh);
    expect(result).toStrictEqual({
      status: 'connected', email: 'fixture@example.com', returnTo: 'account',
    });
  }

  vi.stubGlobal('fetch', vi.fn(offlineIssuer));
  return { signIn, state, idToken };
}
