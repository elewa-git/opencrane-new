/** @file Sign local provider replies and inspect each exchange, renewal and revocation. */
import type { ServerResponse, IncomingMessage } from 'node:http';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import { expect } from 'vitest';
import { sha256Hex } from '@opencrane/events-digest';
import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import { pgDb } from '@opencrane/projections/postgres';
import { exchangePersonalOAuth } from '@opencrane/tools-accounts/testing/consent';
import { callbackFixture } from './consent.ts';
import { requestBody } from './request.ts';
import { events, consentBinding, storage } from './runtime.ts';

type Consent = Awaited<ReturnType<typeof callbackFixture>>;
type Keys = Awaited<ReturnType<typeof generateKeyPair>>;

/** Select which provider reply or failure the account worker will see. */
export const ProviderMode = {
  /** Issue the expected reply for this request. */
  Valid: 'valid',
  /** Allow the replacement token to become due for another renewal. */
  Renewable: 'renewable',
  /** Return a token that will expire during a final access check. */
  Short: 'short',
  /** Claim a lifetime longer than the worker can accept. */
  Excessive: 'lifetime',
  /** Omit the signed identity from the initial response. */
  MissingIdentity: 'missing',
  /** Sign the account in without a refresh token. */
  MissingRefresh: 'no-refresh',
  /** Close the initial exchange before sending its reply. */
  Crash: 'crash',
  /** Begin the response but leave its body incomplete. */
  Timeout: 'timeout',
  /** Rotate the first replacement on a later renewal. */
  Next: 'next',
  /** Drop the connection after receiving a renewal request. */
  Lost: 'lost',
  /** Reject the submitted token as no longer valid. */
  Revoked: 'revoked',
  /** Sign a token for a different client. */
  WrongAudience: 'audience',
  /** Sign a token for a different subject at the same issuer. */
  DifferentAccount: 'account',
  /** Issue a signed replacement that has already expired. */
  Expired: 'expired',
  /** Send the original refresh token back instead of rotating it. */
  Unchanged: 'unrotated',
  /** Return a scope the member did not approve. */
  Scopes: 'scopes',
} as const;

/** Use recognisable synthetic values so tests can detect a private reply in public results. */
const Sample = {
  access: 'result-canary',
  nextAccess: 'next-access-canary',
  refresh: 'refresh-canary',
  nextRefresh: 'next-refresh-canary',
  thirdRefresh: 'third-refresh-canary',
  subject: 'account-123',
  otherSubject: 'another-account',
  otherClient: 'another-client',
  name: 'provider-name-canary',
  missingVerifier: '',
} as const;

/** Keep provider protocol examples independent from the client under test. */
const Wire = {
  grant: 'refresh_token',
  bearer: 'Bearer',
  revoke: '/revoke',
  read: 'read',
  write: 'write',
  algorithm: 'RS256',
} as const;

/** Offer a normal token, another renewable account, or a lifetime outside the accepted range. */
function refreshLifetime(mode: string)
{
  if (mode === ProviderMode.Renewable) {
    return 120;
  }
  if (mode === ProviderMode.Short) {
    return 1;
  }
  if (mode === ProviderMode.Excessive) {
    return 86_401;
  }
  return 300;
}

const millisecondsPerSecond = 1000;
const signedLifetimeSeconds = 300;
const defaultLifetimeSeconds = 3600;

/** Sign the first token for the same browser nonce and account as the consent request. */
async function initialReply(test: Consent, keys: Keys, mode: string, signed: boolean, lifetime: number)
{
  if (!signed || mode === ProviderMode.MissingIdentity)
    return ' {"access_token":"result-canary","token_type":"Bearer"}\n';
  const consentUrl = new URL(test.started.consentUrl);
  const nonce = consentUrl.searchParams.get('nonce');
  const claims = {
    iss: test.configuration.issuer,
    aud: test.configuration.clientId,
    sub: Sample.subject,
    nonce,
    name: Sample.name,
  };
  const signedClaims = new SignJWT(claims);
  signedClaims.setProtectedHeader({ alg: Wire.algorithm });
  signedClaims.setIssuedAt();
  signedClaims.setExpirationTime('1m');
  const token = await signedClaims.sign(keys.privateKey);
  const result = {
    access_token: Sample.access,
    token_type: Wire.bearer,
    id_token: token,
    refresh_token: mode === ProviderMode.MissingRefresh ? undefined : Sample.refresh,
    name: Sample.name,
    scope: Wire.read,
    expires_in: lifetime,
  };
  return JSON.stringify(result);
}

/** Return a replacement only when the simulated provider rotates its refresh token. */
function replacement(mode: string)
{
  if (mode === ProviderMode.Unchanged)
    return Sample.refresh;
  if (mode === ProviderMode.Next)
    return Sample.thirdRefresh;
  return Sample.nextRefresh;
}

/** Track the tokens still accepted by one local provider across a client restart. */
class Provider
{
  readonly revocations: URLSearchParams[] = [];
  private readonly liveTokens = new Set<string>([Sample.access, Sample.refresh]);
  private readonly test: Consent;
  private readonly keys: Keys;
  private readonly mode: string;
  private readonly responseText: string;
  private loseRevocation = false;
  private refreshMode: string = ProviderMode.Valid;
  private beforeReply: (() => Promise<void>) | undefined;
  sends = 0;
  refreshSends = 0;

  /** Keep this account's signer, challenge and original response together. */
  constructor(test: Consent, keys: Keys, mode: string, responseText: string)
  {
    this.test = test;
    this.keys = keys;
    this.mode = mode;
    this.responseText = responseText;
  }

  /** Inspect provider state independently of the local access decision. */
  tokenIsValid(token: string)
  {
    return this.liveTokens.has(token);
  }

  /** Simulate losing the HTTP reply after the provider invalidates the submitted token. */
  loseRevokeReply()
  {
    this.loseRevocation = true;
  }

  /** Choose the provider response to the next renewal of this account. */
  setRefreshMode(value: string)
  {
    this.refreshMode = value;
  }

  /** Let a case change access while the worker waits for a provider response. */
  before(action: () => Promise<void>)
  {
    this.beforeReply = action;
  }

  /** Check the exact grant before rotating tokens or simulating a fault. */
  private async refreshResponse(parameters: URLSearchParams, response: ServerResponse)
  {
    this.refreshSends++;
    response.setHeader('content-type', 'application/json');
    const expected = {
      grant_type: Wire.grant,
      client_id: this.test.configuration.clientId,
      refresh_token: this.refreshMode === ProviderMode.Next ? Sample.nextRefresh : Sample.refresh,
    };
    const grantFieldsCheck = expect(Object.fromEntries(parameters));
    grantFieldsCheck.toEqual(expected);
    await this.beforeReply?.();
    if (this.refreshMode === ProviderMode.Lost) {
      response.destroy();
      return;
    }
    const current = parameters.get('refresh_token')!;
    if (this.refreshMode === ProviderMode.Revoked || !this.tokenIsValid(current)) {
      const invalid = { error: 'invalid_grant' };
      response.end(JSON.stringify(invalid));
      return;
    }
    const now = Math.floor(Date.now() / millisecondsPerSecond);
    const audience = this.refreshMode === ProviderMode.WrongAudience
      ? Sample.otherClient : this.test.configuration.clientId;
    const subject = this.refreshMode === ProviderMode.DifferentAccount
      ? Sample.otherSubject : Sample.subject;
    const claims = {
      iss: this.test.configuration.issuer,
      aud: audience,
      sub: subject,
      iat: now,
      exp: this.refreshMode === ProviderMode.Expired ? now - 1 : now + signedLifetimeSeconds,
    };
    const signedClaims = new SignJWT(claims);
    signedClaims.setProtectedHeader({ alg: Wire.algorithm });
    const idToken = await signedClaims.sign(this.keys.privateKey);
    const refreshToken = replacement(this.refreshMode);
    const reply = {
      access_token: Sample.nextAccess,
      token_type: Wire.bearer,
      refresh_token: refreshToken,
      id_token: idToken,
      scope: this.refreshMode === ProviderMode.Scopes ? Wire.write : Wire.read,
      expires_in: refreshLifetime(this.refreshMode),
    };
    this.liveTokens.delete(current);
    this.liveTokens.add(refreshToken);
    this.liveTokens.add(reply.access_token);
    response.end(JSON.stringify(reply));
  }

  /** Invalidate only the submitted token. Obsolete tokens are a successful no-op. */
  private revoke(parameters: URLSearchParams, response: ServerResponse)
  {
    this.revocations.push(parameters);
    this.liveTokens.delete(parameters.get('token')!);
    if (this.loseRevocation) {
      response.destroy();
    } else {
      response.writeHead(200);
      response.end();
    }
  }

  /** Check the browser challenge before answering a first exchange. */
  async respond(request: IncomingMessage, response: ServerResponse)
  {
    const body = await requestBody(request);
    const parameters = new URLSearchParams(body);
    if (request.url === Wire.revoke) {
      this.revoke(parameters, response);
      return;
    }
    if (parameters.get('grant_type') === Wire.grant) {
      await this.refreshResponse(parameters, response);
      return;
    }
    const verifier = parameters.get('code_verifier') ?? Sample.missingVerifier;
    const digest = Buffer.from(sha256Hex(verifier), 'hex');
    const url = new URL(this.test.started.consentUrl);
    const challengeCheck = expect(digest.toString('base64url'));
    challengeCheck.toBe(url.searchParams.get('code_challenge'));
    const consentCodeCheck = expect(parameters.get('code'));
    consentCodeCheck.toBe('private-callback-canary');
    const requestUrlCheck = expect(request.url);
    requestUrlCheck.toBe('/token');
    this.sends++;
    response.setHeader('content-type', 'application/json');
    await this.beforeReply?.();
    if (this.mode === ProviderMode.Crash) {
      response.destroy();
    } else if (this.mode === ProviderMode.Timeout) {
      response.writeHead(200);
      response.write('{');
    } else {
      response.end(this.responseText);
    }
  }
}

/** Obtain an actual consent claim and exchange it over the local HTTPS connection. */
export async function exchangeFixture(mode: string = ProviderMode.Valid, signed = false,
  lifetime = defaultLifetimeSeconds)
{
  let identityVerification: Parameters<typeof callbackFixture>[0];
  const keys = await generateKeyPair(Wire.algorithm);
  if (signed) {
    const publicKey = await exportSPKI(keys.publicKey);
    identityVerification = { algorithm: Wire.algorithm, publicKey };
  }
  const test = await callbackFixture(identityVerification);
  const claim = await test.callback();
  const custody = test.store.restart();
  const responseText = await initialReply(test, keys, mode, signed, lifetime);
  const service = new Provider(test, keys, mode, responseText);
  /** Keep the Node request listener synchronous. */
  function provider(request: IncomingMessage, response: ServerResponse)
  {
    void service.respond(request, response);
  }
  const providerFixture = await remoteFixture(false, provider);
  /** A restarted worker can recover the reply but has no live permission to send. */
  async function run(restarted = false, supplied = claim)
  {
    const live = restarted ? undefined : supplied;
    const currentCustody = restarted ? test.store.restart() : custody;
    return exchangePersonalOAuth(events.store, consentBinding, test.session, currentCustody,
      test.command, test.loader.loadConfiguration, pgDb(storage.queue), live,
      providerFixture.network);
  }
  return {
    ...test,
    claim,
    custody,
    run,
    before: service.before.bind(service),
    responseText,
    providerFixture,
    setRefreshMode: service.setRefreshMode.bind(service),
    revocations: service.revocations,
    loseRevokeReply: service.loseRevokeReply.bind(service),
    tokenIsValid: service.tokenIsValid.bind(service),
    /** Report how often the worker tried to exchange a saved token. */
    get refreshSends()
    {
      return service.refreshSends;
    },
    /** Report initial sign-in exchanges separately from renewal requests. */
    get sends()
    {
      return service.sends;
    },
  };
}

/** Confirm the original verified provider receipt with the same member and session. */
export async function confirmAccount(test: Awaited<ReturnType<typeof exchangeFixture>>,
  evidence: Awaited<ReturnType<typeof test.run>> | undefined, confirmed = true)
{
  const { confirmPersonalOAuth } = await import('@opencrane/tools-accounts/testing/consent');
  return confirmPersonalOAuth(events.store, consentBinding, test.session, test.custody,
    test.command, evidence, confirmed, pgDb(storage.queue));
}
