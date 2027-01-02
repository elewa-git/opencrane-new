/** @file Describe the user, sign-in behaviour and lifetime of a local test provider. */

import type { z } from 'zod';

/** Send JSON values and leave out claims that the test sets to undefined. */
export type MockClaims = Record<string, z.core.util.JSONType | undefined>;

/** Read the named fields present in a login query or token request. */
export type ProviderFields = Record<string, string | undefined>;

/** Choose the identity and claims to return for the next test sign-in. */
export interface MockUser {
  /** Identify the person within this provider. */
  sub: string;
  /** List the roles to report to the application. */
  roles: string[];
  /** Omit the organisation to exercise a provider that never sends this claim. */
  orgId?: string;
  /** Supply the last sign-in time in Unix seconds or leave it absent. */
  authTime?: number;
  /** Include custom claims, such as roles grouped by organisation. */
  claims?: MockClaims;
}

/** Let the calling test inspect the exchange and stop its own provider. */
export interface MockOidcProvider {
  /** Use this loopback address as the issuer. */
  url: string;
  /** Send this identifier when exchanging a code for a token. */
  clientId: string;
  /** Read the submitted form fields for accepted and refused token requests. */
  tokenRequests: () => ProviderFields[];
  /** Release the HTTP listener after the test. */
  close: () => Promise<void>;
}

/** Choose which OpenID Connect responses the test needs to exercise. */
export interface MockOidcOptions {
  /** Accept requests from this client. Leave unset for the default test client. */
  clientId?: string;
  /** Require this secret in the token form when supplied. */
  clientSecret?: string;
  /** Sign in this person in place of the default test member. */
  user?: MockUser;
  /** Set to false to omit the logout address from discovery. */
  endSession?: boolean;
  /** Override the local logout address or use null to omit it. */
  endSessionEndpoint?: string | null;
  /** Keep the previous sign-in time until the client explicitly requests a fresh login. */
  remembersSession?: boolean;
  /** Answer this many discovery requests with a 503 before succeeding. */
  failDiscovery?: number;
}
