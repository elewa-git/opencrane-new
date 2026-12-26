/** @file Start a loopback OpenID Connect provider for sign-in and logout tests. */

import { randomBytes, randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import { sha256Hex } from '@opencrane/events-digest';
import type {
  MockClaims,
  MockOidcOptions,
  MockOidcProvider,
  MockUser,
  ProviderFields,
} from './mock-oidc-provider.types.ts';

const clientName = 'test-client';
const signingKeyId = 'test-key';
const signingAlgorithm = 'ES256';
const accessTokenBytes = 16;
const accessTokenScheme = 'Bearer';
const freshLogin = { prompt: 'login', maxAge: '0' } as const;
const defaultReturnPath = '/';
const millisecondsPerSecond = 1000;
const oneHourSeconds = 3600;
const providerRoutes = {
  authorise: '/authorize',
  token: '/token',
  keys: '/jwks',
  logout: '/endsession',
} as const;

/** Give the default member an earlier sign-in so the test can recognise a fresh login. */
export const DEFAULT_MOCK_USER: MockUser = {
  sub: 'user-1',
  orgId: 'org-1',
  roles: ['member'],
  authTime: nowSeconds() - oneHourSeconds,
};

/** How long the ID tokens this provider signs stay valid. */
export const MOCK_ID_TOKEN_LIFETIME_SECONDS = 300;

/** Keep the details of a code until its client exchanges it once. */
interface PendingCode {
  redirectUri: string;
  nonce: string | undefined;
  codeChallenge: string;
  user: MockUser;
  used: boolean;
}

/** Share only the settings and codes for the current provider instance. */
interface Provider {
  options: MockOidcOptions;
  clientId: string;
  user: MockUser;
  baseUrl: string;
  codes: Map<string, PendingCode>;
}

type ProviderQuery = { Querystring: ProviderFields };
type TokenForm = { Body: ProviderFields };
type FormResult = (error: Error | null, fields?: ProviderFields) => void;

/** Use the same time unit for sign-in, issue and expiry claims. */
function nowSeconds()
{
  return Math.floor(Date.now() / millisecondsPerSecond);
}

/** Parse the token form and preserve the cause if Fastify cannot read the fields. */
function parseTokenForm(_request: FastifyRequest, body: string | Buffer, done: FormResult)
{
  try {
    const text = typeof body === 'string' ? body : body.toString();
    const entries = new URLSearchParams(text);
    const fields = Object.fromEntries(entries);
    done(null, fields);
  } catch (cause) {
    if (cause instanceof Error) {
      done(cause, undefined);
      return;
    }
    const failure = new Error('form parsing failed', { cause });
    done(failure, undefined);
  }
}

/** Omit logout when the provider has no page. Otherwise advertise the configured address. */
function logoutAddress(options: MockOidcOptions, baseUrl: string)
{
  if (options.endSession === false || options.endSessionEndpoint === null)
    return {};
  const localLogout = baseUrl + providerRoutes.logout;
  return { end_session_endpoint: options.endSessionEndpoint ?? localLogout };
}

/** Advertise only routes and sign-in methods that the local provider implements. */
function discoveryDocument(provider: Provider)
{
  const { baseUrl, options } = provider;
  return {
    issuer: baseUrl,
    authorization_endpoint: baseUrl + providerRoutes.authorise,
    token_endpoint: baseUrl + providerRoutes.token,
    jwks_uri: baseUrl + providerRoutes.keys,
    ...logoutAddress(options, baseUrl),
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: [signingAlgorithm],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    scopes_supported: ['openid', 'profile', 'email'],
  };
}

/** Let a test simulate discovery failures while keeping the signing key available. */
function registerDiscovery(app: FastifyInstance, provider: Provider, publicJwk: JWK)
{
  let discoveryFailuresLeft = provider.options.failDiscovery ?? 0;

  /** Count each failed request before allowing the client to discover this provider. */
  function discover(_request: FastifyRequest, reply: FastifyReply)
  {
    if (discoveryFailuresLeft > 0) {
      discoveryFailuresLeft -= 1;
      reply.code(503);
      reply.send('provider unavailable');
      return;
    }
    const document = discoveryDocument(provider);
    reply.send(document);
  }

  /** Publish only the public key for this provider. */
  function keys()
  {
    return { keys: [publicJwk] };
  }

  app.get('/.well-known/openid-configuration', discover);
  app.get(providerRoutes.keys, keys);
}

/** Keep the remembered sign-in time until the client explicitly requests a fresh login. */
function signedInUser(provider: Provider, query: ProviderFields)
{
  const { user, options } = provider;
  const explicitlyRequested = query['prompt'] === freshLogin.prompt;
  if (options.remembersSession && explicitlyRequested && query['max_age'] === freshLogin.maxAge)
    return { ...user, authTime: nowSeconds() };
  return user;
}

/** Redirect the browser with a fresh code or return to the page requested at logout. */
function registerRedirects(app: FastifyInstance, provider: Provider)
{
  /** Sign in the selected user without a form and bind the code to the original request. */
  function authorise(request: FastifyRequest<ProviderQuery>, reply: FastifyReply)
  {
    const query = request.query;
    const redirectUri = query['redirect_uri'];
    const codeChallenge = query['code_challenge'];
    if (!redirectUri || !codeChallenge) {
      reply.code(400);
      reply.send('missing redirect_uri or code_challenge');
      return;
    }
    const code = randomUUID();
    const user = signedInUser(provider, query);
    const pending = { redirectUri, nonce: query['nonce'], codeChallenge, user, used: false };
    provider.codes.set(code, pending);
    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    const state = query['state'];
    if (state)
      target.searchParams.set('state', state);
    reply.redirect(target.href, 302);
  }

  /** Use the provider home page if the application leaves out its return address. */
  function logOut(request: FastifyRequest<ProviderQuery>, reply: FastifyReply)
  {
    const address = request.query['post_logout_redirect_uri'] ?? defaultReturnPath;
    reply.redirect(address, 302);
  }

  app.get<ProviderQuery>(providerRoutes.authorise, authorise);
  app.get<ProviderQuery>(providerRoutes.logout, logOut);
}

/** Omit claims the provider was asked to leave out of the ID token. */
function tokenClaims(pending: PendingCode)
{
  const { user, nonce } = pending;
  const claims: MockClaims = { roles: user.roles, ...user.claims };
  if (user.orgId !== undefined)
    claims['org_id'] = user.orgId;
  if (user.authTime !== undefined)
    claims['auth_time'] = user.authTime;
  if (nonce)
    claims['nonce'] = nonce;
  return claims;
}

/** Give the client a short-lived test token from the issuer it discovered. */
async function tokenResponse(provider: Provider, pending: PendingCode, privateKey: CryptoKey)
{
  const now = nowSeconds();
  const claims = tokenClaims(pending);
  const token = new SignJWT(claims);
  const header = { alg: signingAlgorithm, kid: signingKeyId };
  token.setProtectedHeader(header);
  token.setIssuer(provider.baseUrl);
  token.setSubject(pending.user.sub);
  token.setAudience(provider.clientId);
  token.setIssuedAt(now);
  token.setExpirationTime(now + MOCK_ID_TOKEN_LIFETIME_SECONDS);
  const idToken = await token.sign(privateKey);
  const accessToken = randomBytes(accessTokenBytes);
  return {
    access_token: accessToken.toString('hex'),
    id_token: idToken,
    token_type: accessTokenScheme,
    expires_in: MOCK_ID_TOKEN_LIFETIME_SECONDS,
  };
}

/** Accept a code only once, from the same redirect address and with the original challenge. */
function consumeCode(provider: Provider, body: ProviderFields)
{
  const code = body['code'];
  const codeVerifier = body['code_verifier'];
  const pending = code ? provider.codes.get(code) : undefined;
  if (!pending || pending.used || !codeVerifier || body['redirect_uri'] !== pending.redirectUri)
    return;
  const digest = sha256Hex(codeVerifier);
  const bytes = Buffer.from(digest, 'hex');
  const expectedChallenge = bytes.toString('base64url');
  if (expectedChallenge !== pending.codeChallenge)
    return;
  pending.used = true;
  return pending;
}

/** Keep both accepted and refused token requests available for assertions. */
function registerTokenExchange(app: FastifyInstance, provider: Provider, privateKey: CryptoKey)
{
  const requests: ProviderFields[] = [];

  /** Check the configured client before allowing a code exchange. */
  async function exchange(request: FastifyRequest<TokenForm>, reply: FastifyReply)
  {
    const body = request.body;
    requests.push(body);
    const { clientSecret } = provider.options;
    const wrongSecret = clientSecret !== undefined && body['client_secret'] !== clientSecret;
    if (body['client_id'] !== provider.clientId || wrongSecret) {
      const failure = { error: 'invalid_client' };
      reply.code(401);
      reply.send(failure);
      return;
    }
    const pending = consumeCode(provider, body);
    if (!pending) {
      const failure = { error: 'invalid_grant' };
      reply.code(400);
      reply.send(failure);
      return;
    }
    const response = await tokenResponse(provider, pending, privateKey);
    reply.send(response);
  }

  /** Return the fields in arrival order, including failed attempts. */
  function tokenRequests()
  {
    return requests;
  }

  const formOptions = { parseAs: 'string' } as const;
  app.addContentTypeParser('application/x-www-form-urlencoded', formOptions, parseTokenForm);
  app.post<TokenForm>(providerRoutes.token, exchange);
  return tokenRequests;
}

/** Bind a fresh provider to a free local port. The caller must close it after the test. */
export async function startMockOidcProvider(options: MockOidcOptions = {}): Promise<MockOidcProvider>
{
  const clientId = options.clientId ?? clientName;
  const user = options.user ?? DEFAULT_MOCK_USER;
  const keyOptions = { extractable: true };
  const { publicKey, privateKey } = await generateKeyPair(signingAlgorithm, keyOptions);
  const key = await exportJWK(publicKey);
  const publicJwk: JWK = { ...key, kid: signingKeyId, use: 'sig', alg: signingAlgorithm };
  const codes = new Map<string, PendingCode>();
  const provider = { options, clientId, user, baseUrl: '', codes };

  const settings = { logger: false };
  const app = Fastify(settings);
  registerDiscovery(app, provider, publicJwk);
  registerRedirects(app, provider);
  const tokenRequests = registerTokenExchange(app, provider, privateKey);

  const address = { port: 0, host: '127.0.0.1' };
  provider.baseUrl = await app.listen(address);

  /** Release the local port even when the client did not finish signing in. */
  function close()
  {
    return app.close();
  }
  return { url: provider.baseUrl, clientId, tokenRequests, close };
}
