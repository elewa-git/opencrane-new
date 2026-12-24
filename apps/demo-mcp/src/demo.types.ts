/** @file Describe what the demo listener needs from its operator and callers. */

import type { IncomingHttpHeaders } from 'node:http';
import type { z } from 'zod';

/** Supply both PEM files when the demo listener accepts HTTPS. */
export interface DemoTls
{
  /** Certificate chain for the hostname used by the caller. */
  cert: Buffer;
  /** Private key for the certificate. Keep it inside the listener. */
  key: Buffer;
}

/** Identify one test account and the actions its key grants. */
export interface DemoAccount
{
  /** Name returned with tool results so tests can check who acted. */
  account: string;
  /** Test key expected in the bearer header. Never return it to a caller. */
  key: string;
  /** Allow a quote read or change. Both accounts can check their own identity. */
  permitted: boolean;
}

/** Enable identity checks with exactly two synthetic accounts. */
export interface DemoCredentials
{
  /** Each distinct key grants only the permissions of its own account. */
  accounts: readonly [DemoAccount, DemoAccount];
}

/** A missing or repeated revision header cannot authorise a tool call. */
export type RevisionHeader = IncomingHttpHeaders['x-opencrane-mcp-revision'];

/** Distinguish a stale tool list from other failures without disclosing request data. */
export const DemoFailure = {
  /** The caller must rediscover the catalogue before calling a tool. */
  Revision: 'revision_mismatch',
  /** Do not expose the request, the supplied key or the validator's message. */
  Request: 'invalid_request',
  /** Only POST requests to the MCP path are served. */
  Method: 'method_refused',
  /** A valid key identifies an account that cannot use the quote tools. */
  Permission: 'not_permitted',
  /** Either the two account names or the two test keys coincide. */
  Accounts: 'invalid_accounts',
  /** A TLS key and its certificate must be configured together. */
  TlsPaths: 'tls_paths_required',
} as const;

/** A JSON argument is optional on the wire. Each tool checks its own fields after the revision. */
export type ToolArguments = z.infer<z.ZodJSONSchema> | undefined;
