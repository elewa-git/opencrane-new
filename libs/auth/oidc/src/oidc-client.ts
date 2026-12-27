/** @file Exchange sign-in details with the identity provider and prepare the member’s session. */
import { URL } from 'node:url';

import * as client from 'openid-client';

import { isIdentityAllowed, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';

import type { LoginRedirect, LoginVerification } from './oidc-client.types.ts';

/** Convert the local clock to the seconds used by provider tokens. */
const millisecondsPerSecond = 1_000;

/** Require the provider to ask the person to sign in again for a sensitive action. */
const freshAuthentication = { max_age: '0', prompt: 'login' } as const;

/** Tell Server when to show the organisation refusal without disclosing either account. */
export const differentOrganisation = 'this account belongs to a different organisation';

/** Thrown when the identity provider rejects or cannot complete a login. */
export class OidcLoginError extends Error
{
}

/** Share discovery only between requests that use the same provider settings. */
const discoveredByConfig = new WeakMap<AuthConfig, Promise<client.Configuration>>();

/** Forget failed discovery so the next sign-in can contact the provider again. */
async function _discover(config: AuthConfig): Promise<client.Configuration>
{
  let discovering = discoveredByConfig.get(config);
  if (!discovering)
  {
    const clientAuth = config.clientSecret
      ? client.ClientSecretPost(config.clientSecret)
      : client.None();
    const insecureOptions = { execute: [client.allowInsecureRequests] };
    const options = config.allowInsecureRequests ? insecureOptions : undefined;
    discovering = client.discovery(
      new URL(config.issuerUrl),
      config.clientId,
      undefined,
      clientAuth,
      options,
    );
    discoveredByConfig.set(config, discovering);
  }
  try
  {
    return await discovering;
  }
  catch (err)
  {
    discoveredByConfig.delete(config);
    throw err;
  }
}

/** Bind the provider redirect to a fresh challenge and this browser session. */
export async function buildLoginRedirect(
  config: AuthConfig,
  requireFreshAuthentication = false,
): Promise<LoginRedirect>
{
  const discovered = await _discover(config);
  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
  const state = client.randomState();
  const nonce = client.randomNonce();
  const parameters = {
    ...(requireFreshAuthentication ? freshAuthentication : {}),
    redirect_uri: config.redirectUri,
    scope: config.scopes,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
    nonce,
  };
  const url = client.buildAuthorizationUrl(discovered, parameters);
  return { url: url.href, state, nonce, codeVerifier };
}

/** Ignore entries that cannot name a role in the provider's list. */
function _isRoleName(value: client.JsonValue): value is string
{
  return typeof value === 'string';
}

/** Accept a list of names or the role keys used by Zitadel. Other shapes grant no roles. */
function _readRoles(raw: client.JsonValue | undefined): string[]
{
  if (Array.isArray(raw))
  {
    const names: readonly client.JsonValue[] = raw;
    return names.filter(_isRoleName);
  }
  if (typeof raw === 'object' && raw !== null)
    return Object.keys(raw);
  return [];
}

/** Finishes login by exchanging the code and reading the ID-token claims. */
export async function completeLogin(
  config: AuthConfig,
  currentUrl: URL,
  flow: LoginVerification,
): Promise<{ session: SessionData }>
{
  const discovered = await _discover(config);

  let tokens: Awaited<ReturnType<typeof client.authorizationCodeGrant>>;
  try
  {
    const checks = {
      pkceCodeVerifier: flow.codeVerifier,
      expectedState: flow.state,
      expectedNonce: flow.nonce,
      idTokenExpected: true,
    };
    tokens = await client.authorizationCodeGrant(discovered, currentUrl, checks);
  }
  catch (err)
  {
    throw new OidcLoginError('the identity provider rejected the login', { cause: err });
  }

  const claims = tokens.claims();
  if (!claims || typeof claims.sub !== 'string' || claims.sub.length === 0)
  {
    throw new OidcLoginError('the identity provider returned no subject claim');
  }

  const orgId = claims[config.orgClaim];
  if (typeof orgId !== 'string' || orgId.length === 0)
  {
    throw new OidcLoginError(`the identity provider returned no "${config.orgClaim}" claim`);
  }
  const identity = { issuer: claims.iss, subject: claims.sub, orgId };
  if (!isIdentityAllowed(config, identity))
  {
    // The reason is fixed text. It never says which organisation the person
    // belongs to, so the callback can show or log it without leaking that.
    throw new OidcLoginError(differentOrganisation);
  }

  // `auth_time` records when the person last signed in, not when this flow
  // ended. Silent SSO may need no password. Treat a missing value as 0 so a
  // step-up check will not mistake this login for a recent sign-in.
  const authTime = typeof claims.auth_time === 'number' ? Math.floor(claims.auth_time) : 0;

  const roles = _readRoles(claims[config.rolesClaim]);

  // Expire the session when the ID token expires or the configured limit is
  // reached, whichever comes first.
  const sessionStartsAt = Math.floor(Date.now() / millisecondsPerSecond);
  const exp = Math.min(claims.exp, sessionStartsAt + config.sessionMaxAgeSeconds);

  const session: SessionData = {
    sub: claims.sub, orgId, roles, authTime, exp,
    emailVerified: claims['email_verified'] === true,
    idToken: tokens.id_token!,
  };
  if (typeof claims['email'] === 'string')
  {
    session.email = claims['email'];
  }
  if (typeof claims['name'] === 'string')
  {
    session.name = claims['name'];
  }
  return { session };
}

/**
 * Builds the provider logout URL, or returns null when discovery gives no
 * logout endpoint. A provider problem must not block logout from this server.
 */
export async function buildLogoutUrl(
  config: AuthConfig,
  idToken: string | undefined,
): Promise<string | null>
{
  if (!idToken)
    return null;
  try
  {
    const discovered = await _discover(config);
    const metadata = discovered.serverMetadata();
    if (!metadata.end_session_endpoint)
    {
      return null;
    }
    // openid-client adds client_id itself. Zitadel needs it together with
    // post_logout_redirect_uri to send the person back to the app.
    const params: Record<string, string> = { id_token_hint: idToken };
    if (config.postLogoutRedirectUri)
    {
      params['post_logout_redirect_uri'] = config.postLogoutRedirectUri;
    }
    const logout = client.buildEndSessionUrl(discovered, params);
    return logout.href;
  }
  catch
  {
    return null;
  }
}
