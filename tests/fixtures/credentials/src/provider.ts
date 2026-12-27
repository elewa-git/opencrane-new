/** @file Sign local provider replies and inspect each exchange, renewal and revocation. */
import { createHash } from 'node:crypto';
import type { ServerResponse, IncomingMessage } from 'node:http';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import { expect } from 'vitest';
import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import { pgDb } from '@opencrane/projections/postgres';
import { exchangePersonalOAuth } from '@opencrane/tools-accounts/testing/consent';
import { type IdentityVerification, callbackFixture } from './consent.ts';
import { events, consentBinding, storage } from './runtime.ts';

function refreshLifetime(mode: string) {
  if (mode === 'renewable') {
    return 120;
  }
  if (mode === 'short') {
    return 1;
  }
  if (mode === 'lifetime') {
    return 86_401;
  }
  return 300;
}

export async function exchangeFixture(mode = 'valid', signed = false, lifetime = 3600) {
  let identityVerification: IdentityVerification | undefined;
  const keys = await generateKeyPair('RS256');
  if (signed) {
    identityVerification = { algorithm: 'RS256', publicKey: await exportSPKI(keys.publicKey) };
  }
  const test = await callbackFixture(identityVerification);
  const claim = await test.callback();
  const custody = test.store.restart();
  let sends = 0;
  let refreshSends = 0;
  const revocations: URLSearchParams[] = [];
  const liveTokens = new Set(['result-canary', 'refresh-canary']);
  function tokenIsValid(token: string) {
    return liveTokens.has(token);
  }
  let loseRevocation = false;
  function loseRevokeReply() {
    loseRevocation = true;
  }
  let refreshMode = 'valid';
  function setRefreshMode(value: string) {
    refreshMode = value;
  }
  async function refreshResponse(parameters: URLSearchParams, response: ServerResponse) {
    refreshSends++;
    response.setHeader('content-type', 'application/json');
    expect(Object.fromEntries(parameters)).toEqual({ grant_type: 'refresh_token',
      client_id: test.configuration.clientId,
      refresh_token: refreshMode === 'next' ? 'next-refresh-canary' : 'refresh-canary' });
    await beforeReply?.();
    if (refreshMode === 'lost') {
      response.destroy();
      return;
    }
    if (refreshMode === 'revoked' || !tokenIsValid(parameters.get('refresh_token')!)) {
      response.end(JSON.stringify({ error: 'invalid_grant' }));
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const audience = refreshMode === 'audience' ? 'another-client' : test.configuration.clientId;
    const subject = refreshMode === 'account' ? 'another-account' : 'account-123';
    const claims = { iss: test.configuration.issuer, aud: audience, sub: subject, iat: now,
      exp: refreshMode === 'expired' ? now - 1 : now + 300 };
    const signedClaims = new SignJWT(claims);
    signedClaims.setProtectedHeader({ alg: 'RS256' });
    const idToken = await signedClaims.sign(keys.privateKey);
    let refreshToken = 'next-refresh-canary';
    if (refreshMode === 'unrotated') {
      refreshToken = 'refresh-canary';
    } else if (refreshMode === 'next') {
      refreshToken = 'third-refresh-canary';
    }
    const reply = { access_token: 'next-access-canary', token_type: 'Bearer',
      refresh_token: refreshToken,
      id_token: idToken, scope: refreshMode === 'scopes' ? 'write' : 'read',
      expires_in: refreshLifetime(refreshMode) };
    liveTokens.delete(parameters.get('refresh_token')!);
    liveTokens.add(refreshToken);
    liveTokens.add(reply.access_token);
    response.end(JSON.stringify(reply));
  }
  let beforeReply: (() => Promise<void>) | undefined;
  let responseText = ' {"access_token":"result-canary","token_type":"Bearer"}\n';
  if (signed && mode !== 'missing') {
    const consentUrl = new URL(test.started.consentUrl);
    const nonce = consentUrl.searchParams.get('nonce');
    const claims = { iss: test.configuration.issuer, aud: test.configuration.clientId,
      sub: 'account-123', nonce, name: 'provider-name-canary' };
    const signedClaims = new SignJWT(claims);
    signedClaims.setProtectedHeader({ alg: 'RS256' });
    signedClaims.setIssuedAt();
    signedClaims.setExpirationTime('1m');
    const token = await signedClaims.sign(keys.privateKey);
    responseText = JSON.stringify({ access_token: 'result-canary', token_type: 'Bearer',
      id_token: token, refresh_token: mode === 'no-refresh' ? undefined : 'refresh-canary',
      name: 'provider-name-canary',
      scope: 'read', expires_in: lifetime });
  }
  async function respond(request: IncomingMessage, response: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk)) {
        throw new Error('Fixture request invalid');
      }
      chunks.push(chunk);
    }
    const parameters = new URLSearchParams(Buffer.concat(chunks).toString());
    if (request.url === '/revoke') {
      revocations.push(parameters);
      // Invalidate only the submitted token. Obsolete tokens are a successful no-op.
      liveTokens.delete(parameters.get('token')!);
      if (loseRevocation) {
        response.destroy();
      } else {
        response.writeHead(200).end();
      }
      return;
    }
    if (parameters.get('grant_type') === 'refresh_token') {
      await refreshResponse(parameters, response);
      return;
    }
    const hash = createHash('sha256');
    hash.update(parameters.get('code_verifier') ?? '');
    expect(hash.digest('base64url')).toBe(
      new URL(test.started.consentUrl).searchParams.get('code_challenge'));
    expect(parameters.get('code')).toBe('private-callback-canary');
    expect(request.url).toBe('/token');
    sends++;
    response.setHeader('content-type', 'application/json');
    await beforeReply?.();
    if (mode === 'crash') {
      response.destroy();
    } else if (mode === 'timeout') {
      response.writeHead(200);
      response.write('{');
    } else {
      response.end(responseText);
    }
  }
  function provider(request: IncomingMessage, response: ServerResponse) {
    void respond(request, response);
  }
  const providerFixture = await remoteFixture(false, provider);
  async function run(restarted = false, supplied = claim) {
    const live = restarted ? undefined : supplied;
    const currentCustody = restarted ? test.store.restart() : custody;
    return exchangePersonalOAuth(events.store, consentBinding, test.session, currentCustody,
      test.command, test.loader.loadConfiguration, pgDb(storage.queue), live,
      providerFixture.network);
  }
  function before(action: () => Promise<void>) {
    beforeReply = action;
  }
  return { ...test, claim, custody, run, before, responseText, providerFixture, setRefreshMode,
    revocations, loseRevokeReply, tokenIsValid,
    get refreshSends() { return refreshSends; },
    get sends() { return sends; } };
}

export async function confirmAccount(test: Awaited<ReturnType<typeof exchangeFixture>>,
  evidence: Awaited<ReturnType<typeof test.run>> | undefined, confirmed = true) {
  const { confirmPersonalOAuth } = await import('@opencrane/tools-accounts/testing/consent');
  return confirmPersonalOAuth(events.store, consentBinding, test.session, test.custody,
    test.command, evidence, confirmed, pgDb(storage.queue));
}
