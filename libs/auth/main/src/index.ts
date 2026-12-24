/** @file Share browser sign-in, session checks and short-lived service credentials. */

export { sessionFor } from './request-session.ts';
export { isIdentityAllowed, isOrganisationSession, loadAuthConfig, type AuthConfig } from './config.ts';

export {
  sessionSchema,
  encodeSession,
  decodeSession,
  readSessionCookie,
  isAuthTimeRecent,
  hasRecentAuth,
  SessionInvalidError,
  SessionExpiredError,
  type SessionCookie,
  type SessionData,
} from './session.ts';

export { flowSchema, encodeFlow, decodeFlow, FlowInvalidError, FLOW_MAX_AGE_SECONDS, type FlowData } from './flow.ts';

export { serializeCookie, clearCookie, cookieValues, type CookieAttributes } from './cookies.ts';

export { sanitizeReturnTo } from './return-to.ts';

export { buildLoginRedirect, completeLogin, buildLogoutUrl, OidcLoginError } from './oidc-client.ts';
export type { LoginRedirect } from './oidc-client.types.ts';

export { EnvelopeError, createEnvelopeCodec } from './codec.ts';

export {
  tokenIssuer,
  computerTokenAudience,
  turnTokenAudience,
  scannerTokenAudience,
  type IssuedToken,
} from './tokens.ts';

export { CommandAccessRefused, verifyCommand } from './command-capability.ts';
export { tokenVerifier } from './tokens.ts';
export { computerCredentials } from './credentials.ts';

export { computerSummary, type ComputerSummary, type TurnSummary,
  type ThreadSummary } from './computer-summary.ts';

export { readComputerControl, isComputerLifecycle, type ComputerControl }
  from './computer-summary.ts';

export { verifyEgressCapability, type EgressCapability } from './tokens.ts';

export { readStorageLease } from './storage-lease.ts';
